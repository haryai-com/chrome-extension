// Throwaway-profile check of the unpacked extension. Phase A uses the real key
// for GET /v1/models only (free). Phase B swaps in a fake key and mocks every
// api.haryai.com call, so even an unmocked request would be refused (401).
// Run: test/browser.sh (makes and deletes the throwaway profile, serves a local
// image, reads the key from ~/.config/haryai/docs-screenshots.key).
// playwright-core is not a dependency here: PLAYWRIGHT points at any copy.
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright-core");
import { readFileSync } from "node:fs";
const [dir, shots, localImg] = process.argv.slice(2);
const KEY = process.env.HARYAI_KEY;
const EXT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const fixture = readFileSync(`${EXT}/test/models.fixture.json`, "utf8");
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) process.exitCode = 1; };

const ctx = await chromium.launchPersistentContext(dir, {
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true, ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging", "--lang=en-US"], viewport: { width: 400, height: 900 },
});
const cdp = await ctx.browser().newBrowserCDPSession();
const { id } = await cdp.send("Extensions.loadUnpacked", { path: EXT });
ok(!!id, `loads unpacked (${id})`);
const sw = ctx.serviceWorkers().find((w) => w.url().includes(id)) || await ctx.waitForEvent("serviceworker", { predicate: (w) => w.url().includes(id) });
await new Promise((r) => setTimeout(r, 500));
for (const m of ["haryai-video", "haryai-edit"]) {
  const res = await sw.evaluate((mid) => new Promise((r) => chrome.contextMenus.update(mid, {}, () => r(chrome.runtime.lastError?.message || "ok"))), m);
  ok(res === "ok", `context menu ${m} registered`);
}
const manifest = await sw.evaluate(() => chrome.runtime.getManifest());
ok(manifest.permissions.join() === "contextMenus,sidePanel,storage,activeTab,scripting,downloads", "permissions");
ok(await sw.evaluate(() => chrome.i18n.getMessage("menuVideo")) === "Make it a video", "menu title localized");

// ---- options: a bad key, then the real one (GET /v1/models only)
const opt = await ctx.newPage();
await opt.goto(`chrome-extension://${id}/src/options.html`);
await opt.fill("#key", "sk-not-a-key");
await opt.click("button[type=submit]");
await opt.waitForFunction(() => document.querySelector("#status").textContent.length > 2);
ok(/refused/.test(await opt.textContent("#status")), `bad key: "${await opt.textContent("#status")}"`);
ok(!(await sw.evaluate(() => chrome.storage.local.get("key"))).key, "bad key not saved");
await opt.fill("#key", KEY);
await opt.click("button[type=submit]");
await opt.waitForFunction(() => /works|refused|reach/.test(document.querySelector("#status").textContent));
ok(/works/.test(await opt.textContent("#status")), `good key: "${await opt.textContent("#status")}"`);
ok((await sw.evaluate(() => chrome.storage.local.get("key"))).key === KEY, "key saved in storage.local");
ok((await opt.getAttribute("#dashboard", "href")) === "https://haryai.com/en/dashboard", "dashboard link");
await opt.screenshot({ path: `${shots}/options.png` });

// ---- side panel with a CORS image (read by the extension directly)
const panel = await ctx.newPage();
const apiCalls = [];
panel.on("request", (r) => { if (r.url().includes("api.haryai.com")) apiCalls.push(`${r.method()} ${r.url()}`); });
await panel.goto(`chrome-extension://${id}/src/sidepanel.html`);
await panel.waitForSelector("#empty:not([hidden])");
ok(true, "no pick: hint shows");
await panel.screenshot({ path: `${shots}/panel-empty.png` });
await sw.evaluate(() => chrome.storage.session.set({ pick: { mode: "video", src: "https://haryai.com/brand/icon-512.png", page: "https://haryai.com/", tabId: null, frameId: 0, at: Date.now() } }));
await panel.waitForFunction(() => document.querySelector("#picked").src.startsWith("data:image/jpeg"), null, { timeout: 15000 });
ok(true, "CORS image read and resized to a JPEG data: URL");
const models = JSON.parse(fixture).data.filter((m) => m.kind === "video");
const n = await panel.$$eval("#vModel option", (o) => o.length);
ok(n === models.length, `video models from /v1/models: ${n}`);
const sel = await panel.$eval("#vModel", (s) => s.selectedOptions[0].textContent);
ok(sel === "Seedance 2.0 mini", `default video model: ${sel}`);
ok((await panel.$eval("#vRes", (s) => s.value)) === "720p" && (await panel.$eval("#vSec", (s) => s.value)) === "5", "default 720p 5 s");
const q = await panel.textContent("#quote");
ok(q === "About $0.12", `quote: ${q} (0.02495 x 5)`);
await panel.click("#presets button:nth-child(2)");
ok((await panel.$eval("#vRole", (s) => s.value)) === "reference_image" && (await panel.inputValue("#prompt")).startsWith("A model wears"), "preset sets prompt and role");
await panel.selectOption("#vModel", { label: "HappyWan" });
const hw = await panel.$$eval("#vSec option", (o) => [o[0].value, o.at(-1).value]);
ok(hw.join() === "2,45", `HappyWan seconds from data: ${hw}`);
const framesOnly = models.find((m) => m.references && !m.references.image);
if (framesOnly) {
  await panel.selectOption("#vModel", framesOnly.id);
  const chips = await panel.$$eval("#presets button", (b) => b.length);
  const refOff = await panel.$eval('#vRole option[value="reference_image"]', (o) => o.disabled);
  ok(chips === 2 && refOff && (await panel.$eval("#vRole", (s) => s.value)) === "first_frame", `${framesOnly.name}: first-frame presets only (${chips}), reference option off`);
}
await panel.selectOption("#vModel", { label: "Seedance 2.0 mini" });
await panel.selectOption("#vRes", "480p");
await panel.selectOption("#vSec", "4");
ok((await panel.textContent("#quote")) === "About $0.046", `quote 480p 4 s: ${await panel.textContent("#quote")}`);
ok(await panel.$eval("#submit", (b) => !b.disabled), "submit enabled (not clicked with the real key)");
await panel.screenshot({ path: `${shots}/panel-video.png`, fullPage: true });
await panel.click(".tabs button[data-mode=edit]");
const im = await panel.$eval("#iModel", (s) => s.selectedOptions[0].textContent);
ok(/Nano Banana 2\.1|Seedream/.test(im), `default image model: ${im}, quote ${await panel.textContent("#quote")}`);
await panel.click("#presets button:nth-child(1)");
await panel.screenshot({ path: `${shots}/panel-edit.png`, fullPage: true });
ok(apiCalls.every((c) => c.startsWith("GET https://api.haryai.com/v1/models")), `only GET /v1/models reached the API: ${[...new Set(apiCalls)].join(", ")}`);

// ---- phase B: fake key, everything on api.haryai.com mocked
const seen = [];
await ctx.route("https://api.haryai.com/**", async (route) => {
  const r = route.request();
  const url = r.url();
  seen.push({ method: r.method(), url, auth: r.headers().authorization, body: r.postData() });
  if (url.endsWith("/v1/models")) return route.fulfill({ status: 200, contentType: "application/json", body: fixture });
  if (url.endsWith("/api/v3/contents/generations/tasks")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "cgt-mock" }) });
  if (url.includes("/tasks/cgt-mock")) {
    const polls = seen.filter((s) => s.url.includes("cgt-mock")).length;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(polls < 2 ? { id: "cgt-mock", status: "running" } : { id: "cgt-mock", status: "succeeded", content: { video_url: "https://api.haryai.com/mock.mp4" } }) });
  }
  if (url.endsWith("/v1/images/edits") || url.endsWith("/v1/images/generations")) {
    const png = readFileSync(`${EXT}/icons/icon-128.png`).toString("base64");
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [{ b64_json: png }] }) });
  }
  if (url.endsWith("mock.mp4")) return route.fulfill({ status: 200, contentType: "video/mp4", body: "" });
  return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: { message: "user quota is not enough", code: "insufficient_user_quota" } }) });
});
await sw.evaluate(() => chrome.storage.local.set({ key: "sk-fake-for-mocks" }));
await panel.waitForTimeout(1500);
await panel.click(".tabs button[data-mode=video]");
await panel.click("#presets button:nth-child(1)");
await panel.selectOption("#vRes", "480p");
await panel.selectOption("#vSec", "4");
await panel.click("#submit");
await panel.waitForSelector("#progress:not([hidden])");
ok(true, "progress shows while polling");
await panel.waitForSelector("#result:not([hidden])", { timeout: 30000 });
const submit = seen.find((s) => s.method === "POST" && s.url.endsWith("/generations/tasks"));
const body = JSON.parse(submit.body);
ok(submit.auth === "Bearer sk-fake-for-mocks", "submit carries the key");
ok(body.model === "doubao-seedance-2-0-mini-260615" && body.duration === 4 && body.resolution === "480p" && body.ratio === "adaptive" && body.content[1].role === "first_frame" && body.content[1].image_url.url.startsWith("data:image/jpeg;base64,"), `video body: ${JSON.stringify({ ...body, content: [body.content[0], { ...body.content[1], image_url: { url: body.content[1].image_url.url.slice(0, 30) + "…" } }] })}`);
ok((await panel.getAttribute("#resultVideo", "src")) === "https://api.haryai.com/mock.mp4", "result video shown after polling");
const job = (await sw.evaluate(() => chrome.storage.session.get("job"))).job;
ok(job.status === "succeeded" && job.taskId === "cgt-mock", "job kept in session storage");

// edit with Nano Banana: multipart with the file
await panel.click(".tabs button[data-mode=edit]");
await panel.selectOption("#iModel", { label: "Nano Banana 2.1" });
await panel.click("#presets button:nth-child(1)");
await panel.click("#submit");
await panel.waitForFunction(() => document.querySelector("#resultImage").src.startsWith("blob:"), null, { timeout: 15000 });
const edit = seen.find((s) => s.url.endsWith("/v1/images/edits"));
ok(edit && /name="image"; filename="image.jpg"/.test(edit.body || "") && /name="image_size"/.test(edit.body || ""), "Nano Banana edit sent as multipart with the image file");
await panel.screenshot({ path: `${shots}/panel-edit-result.png`, fullPage: true });

// balance error (mock 403 on Seedream generations? use an unmocked path): GPT edit goes to /v1/images/edits -> mocked OK; force the error via a new route
await ctx.unroute("https://api.haryai.com/**");
await ctx.route("https://api.haryai.com/**", (route) => route.request().url().endsWith("/v1/models")
  ? route.fulfill({ status: 200, contentType: "application/json", body: fixture })
  : route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: { message: "user quota is not enough", type: "new_api_error", code: "insufficient_user_quota" } }) }));
await panel.click("#submit");
await panel.waitForSelector("#error:not([hidden])");
ok(/balance is too low/.test(await panel.textContent("#errorText")) && (await panel.getAttribute("#errorActions a", "href")) === "https://haryai.com/en/dashboard", `balance error: ${await panel.textContent("#errorText")}`);
await panel.screenshot({ path: `${shots}/panel-error.png`, fullPage: true });

// a page image the extension can't read (local server, no CORS, no activeTab in this test)
await sw.evaluate((src) => chrome.storage.session.set({ pick: { mode: "edit", src, page: src, tabId: null, frameId: 0, at: Date.now() } }), localImg);
await panel.waitForTimeout(2000);
ok((await panel.$eval("#picked", (i) => i.src)) === localImg, "unreadable image: falls back to its URL");
await panel.selectOption("#iModel", { label: "Nano Banana 2.1" });
await panel.fill("#prompt", "x");
await panel.dispatchEvent("#prompt", "input");
await panel.click("#submit");
await panel.waitForSelector("#error:not([hidden])");
ok(/couldn't be read/.test(await panel.textContent("#errorText")) && /Allow images from 127.0.0.1/.test(await panel.textContent("#errorActions")), `needs bytes: "${await panel.textContent("#errorText")}" + "${await panel.textContent("#errorActions")}"`);

// zh_CN words render
const zh = JSON.parse(readFileSync(`${EXT}/_locales/zh_CN/messages.json`, "utf8"));
ok(zh.menuVideo.message === "把这张图做成视频", "zh_CN messages present");
await ctx.close();
