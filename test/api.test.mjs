// node --test: the parts that cost nothing to check. models.fixture.json is a
// real GET /v1/models reply (video and image cards only); `npm run fixture`
// refreshes it with HARYAI_KEY.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  classifyError, clampSeconds, defaultResolution, defaultSize, fetchModels, gptImageSize, imageOf, imageQuote, imageRequest,
  framesOnly, mediaModels, money, nearestRatio, parseTask, pollDelay, pollUrl, secondsOf, seedreamSize, taskIdOf, takesUrl, videoQuote, videoRequest,
} from "../src/api.js";

const reply = JSON.parse(readFileSync(new URL("./models.fixture.json", import.meta.url), "utf8"));
const { video, image } = mediaModels(reply);
const byId = (id) => [...video, ...image].find((m) => m.id === id);

test("media models: kinds split, cheapest first, chat left out", () => {
  assert.ok(video.length > 0 && image.length > 0);
  assert.ok(video.every((m) => m.kind === "video") && image.every((m) => m.kind === "image"));
  const low = (m) => Math.min(...Object.values(m.price.perSecond));
  for (let i = 1; i < video.length; i++) assert.ok(low(video[i - 1]) <= low(video[i]));
  assert.ok(!mediaModels({ data: [{ id: "x", kind: "chat", price: {} }] }).video.length);
});

test("default video model is the cheapest one in the data", () => {
  const cheapest = Math.min(...video.map((m) => Math.min(...Object.values(m.price.perSecond))));
  assert.equal(Math.min(...Object.values(video[0].price.perSecond)), cheapest);
});

test("video quote = per-second price x seconds, and matches the token billing", () => {
  for (const m of video) {
    for (const res of m.resolutions) {
      const q = videoQuote(m, res, m.seconds.min);
      assert.ok(Math.abs(q - m.price.perSecond[res] * m.seconds.min) < 1e-12);
      // Seedance: tokens per second x official $/1M (no reference video) x share.
      const b = m.billing;
      if (b?.tokensPerSecond) {
        const [w, h] = b.sizes[res];
        assert.ok(Math.abs(b.tokensPerSecond[res] - (w * h * 24) / 1024) < 1, `${m.id} ${res} tokens`);
        const perSecond = (b.tokensPerSecond[res] * b.officialPerMillionTokens[res].noRef * b.share) / 1e6;
        assert.ok(Math.abs(perSecond - m.price.perSecond[res]) / m.price.perSecond[res] < 0.01, `${m.id} ${res}: ${perSecond} vs ${m.price.perSecond[res]}`);
      }
    }
  }
  assert.equal(videoQuote(video[0], "4096p", 5), null);
});

test("image quote = per-image price + one reference image", () => {
  for (const m of image) for (const s of m.sizes) assert.equal(imageQuote(m, s), m.price.perImage[s] + (m.price.perReferenceImage || 0));
});

test("defaults and limits come from the card", () => {
  for (const m of video) {
    assert.ok(m.resolutions.includes(defaultResolution(m)));
    assert.equal(clampSeconds(m, 999), m.seconds.max);
    assert.equal(clampSeconds(m, 0), m.seconds.min);
    assert.deepEqual([secondsOf(m)[0], secondsOf(m).at(-1)], [m.seconds.min, m.seconds.max]);
  }
  for (const m of image) assert.ok(m.sizes.includes(defaultSize(m)));
  const sd = image.find((m) => m.dialect === "size");
  if (sd && sd.price.perImage["1K"] === sd.price.perImage["1.5K"]) assert.equal(defaultSize(sd), "1.5K");
});

test("money", () => {
  assert.equal(money(0.0464), "$0.046");
  assert.equal(money(0.1), "$0.1");
  assert.equal(money(1.234), "$1.23");
});

test("ratios and pixel sizes", () => {
  assert.equal(nearestRatio(1920, 1080), "16:9");
  assert.equal(nearestRatio(800, 1000), "3:4");
  assert.equal(nearestRatio(1000, 1000), "1:1");
  assert.equal(seedreamSize("1.5K", 1000, 1000), "1520x1520");
  const [w, h] = seedreamSize("1.5K", 1600, 900).split("x").map(Number);
  assert.ok(w * h <= 2_610_000 && w % 16 === 0 && h % 16 === 0);
  assert.equal(gptImageSize("1K", 1000, 1000), "1024x1024");
  const [gw, gh] = gptImageSize("4K", 4000, 1000).split("x").map(Number);
  assert.ok(gw <= 3840 && gw / gh <= 3.01);
});

const pick = (api) => video.find((m) => (m.api || "ark") === api);

test("Seedance request: ModelArk format, image as first frame, adaptive ratio, duration always sent", () => {
  const m = pick("ark");
  const r = videoRequest(m, { prompt: "spin", image: "data:image/jpeg;base64,AAAA", width: 800, height: 1000, resolution: "480p", seconds: 4 });
  assert.equal(r.url, "https://api.haryai.com/api/v3/contents/generations/tasks");
  assert.deepEqual(r.body, {
    model: m.id,
    content: [{ type: "text", text: "spin" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" }, role: "first_frame" }],
    duration: 4, resolution: "480p", ratio: "adaptive", generate_audio: false,
  });
  const ref = videoRequest(m, { prompt: "walk", image: "https://x/y.jpg", width: 800, height: 1000, role: "reference_image", resolution: "720p", seconds: 5, audio: true });
  assert.equal(ref.body.ratio, "3:4");
  assert.equal(ref.body.content[1].role, "reference_image");
  assert.equal(ref.body.generate_audio, true);
});

test("A frames-only model (references.image 0 on its card) gets the image as its first frame, never a reference", () => {
  const m = video.find(framesOnly);
  assert.ok(m, "the fixture has a model that takes no reference images");
  assert.ok(video.some((x) => !framesOnly(x)));
  const r = videoRequest(m, { prompt: "walk", image: "https://x/y.jpg", width: 800, height: 1000, role: "reference_image", resolution: "480p", seconds: m.seconds.min });
  assert.equal(r.body.content[1].role, "first_frame");
  assert.equal(r.body.generate_audio, m.audio === "always" ? true : false);
  assert.equal("return_last_frame" in r.body, false);
});

test("HappyWan request: DashScope format with the async header", () => {
  const m = pick("dashscope");
  if (!m) return;
  const r = videoRequest(m, { prompt: "spin", image: "https://x/y.jpg", width: 1600, height: 900, resolution: "720p", seconds: 5 });
  assert.equal(r.url, "https://api.haryai.com/api/v1/services/aigc/video-generation/video-synthesis");
  assert.equal(r.headers["X-DashScope-Async"], "enable");
  assert.deepEqual(r.body, {
    model: m.id,
    input: { prompt: "spin", media: [{ type: "first_frame", url: "https://x/y.jpg" }] },
    parameters: { resolution: "720P", duration: 5, ratio: "adaptive", audio: false },
  });
});

test("task ids, poll URLs and task states", () => {
  assert.equal(taskIdOf("ark", { id: "cgt-1" }), "cgt-1");
  assert.equal(taskIdOf("dashscope", { output: { task_id: "t-1", task_status: "PENDING" } }), "t-1");
  assert.equal(pollUrl("ark", "cgt-1"), "https://api.haryai.com/api/v3/contents/generations/tasks/cgt-1");
  assert.equal(pollUrl("dashscope", "t-1"), "https://api.haryai.com/api/v1/tasks/t-1");
  assert.deepEqual(parseTask("ark", { status: "queued" }), { status: "running" });
  assert.deepEqual(parseTask("ark", { status: "succeeded", content: { video_url: "https://api.haryai.com/v.mp4" } }), { status: "succeeded", videoUrl: "https://api.haryai.com/v.mp4" });
  assert.equal(parseTask("ark", { status: "failed", error: { code: "InputImageSensitiveContentDetected", message: "x" } }).status, "failed");
  assert.deepEqual(parseTask("dashscope", { output: { task_status: "RUNNING" } }), { status: "running" });
  assert.equal(parseTask("dashscope", { output: { task_status: "SUCCEEDED", video_url: "u" } }).videoUrl, "u");
  assert.equal(parseTask("dashscope", { output: { task_status: "FAILED", code: "DataInspectionFailed", message: "m" } }).error.code, "DataInspectionFailed");
  assert.equal(pollDelay(10), 5);
  assert.equal(pollDelay(120), 10);
});

test("image requests by dialect", () => {
  const blob = new Blob(["x"], { type: "image/jpeg" });
  const img = { url: "data:image/jpeg;base64,AAAA", blob };
  const sd = image.find((m) => m.dialect === "size");
  const r1 = imageRequest(sd, { prompt: "white", image: img, width: 1000, height: 1000, size: "1.5K" });
  assert.equal(r1.url, "https://api.haryai.com/v1/images/generations");
  assert.deepEqual(r1.body, { model: sd.id, prompt: "white", size: "1520x1520", image: [img.url], response_format: "b64_json" });
  assert.ok(takesUrl(sd));

  const nb = image.find((m) => m.dialect === "aspect");
  const r2 = imageRequest(nb, { prompt: "white", image: img, width: 1000, height: 1000, size: "1K" });
  assert.equal(r2.url, "https://api.haryai.com/v1/images/edits");
  assert.deepEqual(r2.body.map(([k]) => k), ["model", "prompt", "image_size", "image"]);
  assert.throws(() => imageRequest(nb, { prompt: "x", image: { url: "https://x" }, width: 1, height: 1, size: "1K" }), /needs-bytes/);
  assert.ok(!takesUrl(nb));

  const gpt = image.find((m) => m.dialect === "openai");
  const r3 = imageRequest(gpt, { prompt: "white", image: img, width: 1600, height: 900, size: "1K" });
  assert.deepEqual(Object.fromEntries(r3.body.slice(0, 4)), { model: gpt.id, prompt: "white", size: "1360x768", quality: "high" });
  assert.equal(r3.body[4][0], "image[]");

  assert.deepEqual(imageOf({ data: [{ b64_json: "QQ==" }] }), { b64: "QQ==" });
  assert.deepEqual(imageOf({ data: [{ url: "u" }] }), { url: "u" });
  assert.equal(imageOf({ data: [] }), null);
});

test("errors in plain words", () => {
  assert.equal(classifyError(401, "").kind, "key");
  assert.equal(classifyError(403, JSON.stringify({ error: { message: "user quota is not enough", type: "new_api_error", code: "insufficient_user_quota" } })).kind, "balance");
  assert.equal(classifyError(400, JSON.stringify({ error: { message: "No available channel for model x", code: "model_not_found" } })).kind, "model");
  assert.equal(classifyError(0, JSON.stringify({ error: { code: "OutputVideoSensitiveContentDetected", message: "The output video may contain sensitive content" } })).kind, "refused");
  assert.equal(classifyError(0, JSON.stringify({ error: { code: "x", message: "the output video may be related to copyright restrictions" } })).kind, "copyright");
  assert.equal(classifyError(0, JSON.stringify({ error: { code: "DataInspectionFailed", message: "m" } })).kind, "refused");
  assert.equal(classifyError(400, JSON.stringify({ error: { code: "InvalidParameter", message: "Failed to download the image from url" } })).kind, "image");
  assert.equal(classifyError(429, JSON.stringify({ error: { code: "RateLimitExceeded", message: "busy" } })).kind, "busy");
  assert.equal(classifyError(400, "plain words").kind, "failed");
});

test("fetchModels sends the key only to api.haryai.com and maps 401", async () => {
  const seen = [];
  const ok = await fetchModels("k1", async (url, init) => {
    seen.push([url, init.headers.Authorization]);
    return new Response(JSON.stringify(reply));
  });
  assert.deepEqual(seen, [["https://api.haryai.com/v1/models", "Bearer k1"]]);
  assert.equal(ok.video.length, video.length);
  await assert.rejects(fetchModels("bad", async () => new Response("{}", { status: 401 })), (e) => e.kind === "key");
});

test("every model the fixture lists has a usable card", () => {
  for (const m of video) assert.ok(byId(m.id).seconds.min >= 1 && m.resolutions.every((r) => typeof m.price.perSecond[r] === "number"));
  for (const m of image) assert.ok(["size", "aspect", "openai"].includes(m.dialect), `${m.id} dialect ${m.dialect}`);
});
