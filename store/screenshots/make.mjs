// The store screenshots (1280x800: a demo page and the side panel side by
// side) and the 440x280 promo tile, from a throwaway headless Chrome. No API
// call is made: a fake key, and every api.haryai.com request is answered from
// files of a real earlier run (a video and an edited image of our logo).
//
//   PLAYWRIGHT=<playwright-core/index.mjs> node store/screenshots/make.mjs <video.mp4> <edited.png>
// Needs python3 with Pillow for putting the two halves together.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT || "playwright-core");
const [mp4, edited] = process.argv.slice(2);
const OUT = new URL(".", import.meta.url).pathname;
const EXT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const IMG = "https://haryai.com/brand/icon-512.png";
const fixture = readFileSync(join(EXT, "test/models.fixture.json"), "utf8");
const summary = readFileSync(join(EXT, "store/en.md"), "utf8").match(/## Summary[^\n]*\n\n([^:]+):/)[1];
const name = JSON.parse(readFileSync(join(EXT, "_locales/en/messages.json"), "utf8")).extName.message;

const profile = mkdtempSync(join(tmpdir(), "hx-shots-"));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true, ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging", "--lang=en-US"],
  deviceScaleFactor: 1,
});
try {
  const { id } = await (await ctx.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: EXT });
  const sw = ctx.serviceWorkers().find((w) => w.url().includes(id)) || await ctx.waitForEvent("serviceworker", { predicate: (w) => w.url().includes(id) });
  let polls = 0;
  await ctx.route("https://api.haryai.com/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("/v1/models")) return route.fulfill({ contentType: "application/json", body: fixture });
    if (url.endsWith("/generations/tasks")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ id: "cgt-demo" }) });
    if (url.includes("/tasks/cgt-demo")) return route.fulfill({ contentType: "application/json", body: JSON.stringify(++polls < 2 ? { status: "running" } : { status: "succeeded", content: { video_url: "https://api.haryai.com/demo.mp4" } }) });
    if (url.endsWith("/demo.mp4")) return route.fulfill({ contentType: "video/mp4", body: readFileSync(mp4) });
    if (url.endsWith("/v1/images/edits")) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: [{ b64_json: readFileSync(edited).toString("base64") }] }) });
    return route.fulfill({ status: 404, body: "{}" });
  });
  await sw.evaluate(() => chrome.storage.local.set({ key: "sk-demo" }));

  // The page: a plain brand-assets page holding the image.
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 880, height: 800 });
  await page.setContent(`<!doctype html><html><body style="margin:0;font-family:system-ui,-apple-system,sans-serif;color:#1a1a1a;background:#fff">
    <div style="height:56px;border-bottom:1px solid #eee;display:flex;align-items:center;padding:0 32px;gap:24px;font-size:14px;color:#666">
      <b style="color:#1a1a1a;font-weight:600">Brand assets</b><span>Logos</span><span>Colours</span><span>Type</span></div>
    <div style="display:flex;gap:40px;padding:48px 32px">
      <div style="background:#f5f4f2;border-radius:14px;width:420px;height:420px;display:flex;align-items:center;justify-content:center">
        <img src="${IMG}" style="width:300px;height:300px;border-radius:24px"></div>
      <div style="flex:1;padding-top:12px">
        <div style="font-size:13px;color:#888">App icon</div>
        <div style="font-size:30px;margin:6px 0 14px">Logo, 512 px</div>
        <div style="font-size:15px;line-height:1.7;color:#555">The square mark on its orange ground. PNG with transparent corners, for app stores, favicons and social profiles.</div>
        <div style="margin-top:28px;display:flex;gap:10px"><span style="border:1px solid #ddd;border-radius:999px;padding:8px 18px;font-size:14px">PNG</span><span style="border:1px solid #ddd;border-radius:999px;padding:8px 18px;font-size:14px">SVG</span></div>
      </div></div></body></html>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  const pageShot = (await page.screenshot()).toString("base64");

  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 400, height: 800 });
  await panel.goto(`chrome-extension://${id}/src/sidepanel.html`);
  await sw.evaluate((src) => chrome.storage.session.set({ pick: { mode: "video", src, page: src, tabId: null, frameId: 0, at: Date.now() } }), IMG);
  await panel.waitForFunction(() => document.querySelector("#picked").src.startsWith("data:image/jpeg"));

  const pagePng = join(profile, "page.png");
  writeFileSync(pagePng, Buffer.from(pageShot, "base64"));
  const compose = async (file, panelShot) => {
    const panelPng = join(profile, "panel.png");
    writeFileSync(panelPng, Buffer.from(panelShot, "base64"));
    execFileSync("python3", ["-c", `
from PIL import Image
import sys
page, panel, out = sys.argv[1:]
c = Image.new("RGB", (1280, 800), "white")
c.paste(Image.open(page).convert("RGB").crop((0, 0, 879, 800)), (0, 0))
c.paste(Image.new("RGB", (1, 800), (220, 220, 220)), (879, 0))
c.paste(Image.open(panel).convert("RGB").crop((0, 0, 400, 800)), (880, 0))
c.save(out)`, pagePng, panelPng, join(OUT, file)]);
  };
  const snap = async () => (await panel.screenshot()).toString("base64");

  // 1. make a video
  await panel.click("#presets button:nth-child(1)");
  await panel.selectOption("#vRes", "480p");
  await panel.selectOption("#vSec", "4");
  await compose("1-make-video.png", await snap());
  // 2. the video
  await panel.click("#submit");
  await panel.waitForSelector("#result:not([hidden])", { timeout: 30000 });
  // Play to a frame mid-turn and pause there (the mocked reply can't seek).
  await panel.$eval("#resultVideo", (v) => new Promise((r) => {
    v.controls = false; // the paused-state overlay hides the frame
    v.muted = true;
    const check = () => (v.currentTime >= 0.8 ? (v.pause(), setTimeout(r, 400)) : setTimeout(check, 50));
    v.play().then(check, r);
  }));
  await panel.evaluate(() => document.querySelector("#result").scrollIntoView({ block: "end" }));
  await compose("2-video-result.png", await snap());
  // 3. edit
  await panel.evaluate(() => window.scrollTo(0, 0));
  await panel.click(".tabs button[data-mode=edit]");
  await panel.selectOption("#iModel", { label: "Nano Banana 2.1" });
  await panel.click("#presets button:nth-child(1)");
  await compose("3-edit.png", await snap());
  // 4. the edited image
  await panel.click("#submit");
  await panel.waitForFunction(() => document.querySelector("#resultImage").src.startsWith("blob:"));
  await panel.evaluate(() => document.querySelector("#result").scrollIntoView({ block: "end" }));
  await compose("4-edit-result.png", await snap());

  // Promo tile: the logo, the name, the discount line from the summary.
  const tile = await ctx.newPage();
  await tile.setViewportSize({ width: 440, height: 280 });
  await tile.setContent(`<body style="margin:0;width:440px;height:280px;background:#fff;font-family:system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 36px;box-sizing:border-box;gap:14px">
    <img src="${IMG}" style="width:56px;height:56px;border-radius:12px">
    <div style="font-size:26px;color:#1a1a1a">${name}</div>
    <div style="font-size:22px;color:#ee4d0d;font-weight:600">${summary}</div></body>`);
  await tile.waitForFunction(() => document.images[0].complete);
  await tile.screenshot({ path: join(OUT, "promo-440x280.png") });
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log("written to", OUT);
