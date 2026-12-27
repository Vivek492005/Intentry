// capture.mjs: capture the live Intentry site frame by frame, as it is (view A) or as a wireframe (view B).
//   FILM_TOOLS=<folder with playwright-core> node capture.mjs <dir> --view A|B [--only 0,111,560] [--stop N]
// Writes <dir>/A/0000.jpg ... or <dir>/B/0000.jpg ... (2160x1761: viewport 1440x1174 at deviceScaleFactor 1.5)
// and <dir>/capture-A.json or capture-B.json (per frame: scroll, mouse, element boxes, banned-text hits).
// Run it once per view (the two can run side by side); check.mjs then compares the two passes frame by frame.
//
// Determinism: Playwright's fake clock owns Date, timers, performance.now and requestAnimationFrame. It is paused
// before the page loads and moves exactly 1000/30 ms per frame. CSS animations and transitions don't follow that
// clock, so every frame they are paused and set to the virtual time. Math.random is seeded (mulberry32). Mouse path
// and scroll come from plan.mjs, so both passes get the same input on the same frame.
//
// Why two passes and not one page switched between looks: switching a stylesheet on mid-animation cancels the
// transitions it touches (they jump to their end), so the wireframe showed a later state than the site.
// In view B the wireframe stylesheet is there from the first byte and is never switched, so nothing is cancelled.
// It changes only paint (a grey filter on the root, outlines, hidden pictures), never sizes or positions.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FPS, SEGMENTS, FRAMES } from "./plan.mjs";

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const OUT = resolve(process.argv[2] || "frames");
const VIEW = arg("--view");
if (!["A", "B"].includes(VIEW)) { console.error("usage: node capture.mjs <dir> --view A|B [--only list] [--stop N]"); process.exit(2); }
const ONLY = arg("--only") ? new Set(arg("--only").split(",").map(Number)) : null;
const STOP = arg("--stop") ? Number(arg("--stop")) : FRAMES;
const URL = "https://vivek492005.github.io/Intentry/?intro";
const { chromium } = createRequire(join(process.env.FILM_TOOLS || ".", "x.js"))("playwright-core");
mkdirSync(join(OUT, VIEW), { recursive: true });

// A filter on the root element is the one filter that does not change where fixed elements sit.
const WF_CSS = `
html[data-wf] { filter: grayscale(1) contrast(.62) brightness(1.18) !important; }
html[data-wf] *, html[data-wf] *::before, html[data-wf] *::after { background-image: none !important; box-shadow: none !important; text-shadow: none !important; }
html[data-wf] :is(header, nav, main, section, footer, div, article, figure, ul, ol, li, p, h1, h2, h3, h4, a, button, pre, table, th, td, img, video, canvas, svg) {
  outline: 1px solid rgba(0,0,0,.42) !important; outline-offset: -1px !important; }
html[data-wf] :is(img, video) { object-position: -99999px 0 !important; background-color: #d6d6d2 !important;
  background-image: linear-gradient(to top right, transparent calc(50% - .6px), #8b8b87 50%, transparent calc(50% + .6px)),
    linear-gradient(to bottom right, transparent calc(50% - .6px), #8b8b87 50%, transparent calc(50% + .6px)) !important; }
html[data-wf] .vignette { background-image: radial-gradient(rgba(0,0,0,.18) 1px, transparent 1.5px) !important; background-size: 14px 14px !important; }
#wf-labels { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; }
#wf-labels i { position: absolute; font: 500 22px/1 "Geist Mono", ui-monospace, monospace; font-style: normal; color: #1f1f1d;
  background: #f4f4f0; outline: 1px solid rgba(0,0,0,.45); padding: 5px 8px; white-space: nowrap; }`;

const INIT = ([view, css]) => {
  // The fake performance.now starts 0-2 ms off from run to run, while requestAnimationFrame times sit on a fixed grid,
  // so code that mixes the two (the opening does) drifted between passes. Derive it from the fake Date, which is exact.
  const base = Date.now(), dateNow = Date.now.bind(Date);
  Object.defineProperty(performance, "now", { value: () => dateNow() - base, configurable: true });
  let a = 0x1f2e3d4c; // mulberry32
  Math.random = function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  if (view === "B") {
    const st = document.createElement("style"); st.id = "wf-css"; st.textContent = css;
    // an attribute, not a class: the site's head script resets the root's className
    const apply = () => { document.documentElement.append(st); document.documentElement.setAttribute("data-wf", ""); };
    // init scripts can run before the parser has made <html>; apply the moment it exists, before any style is computed
    if (document.documentElement) apply();
    else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); apply(); } }).observe(document, { childList: true });
  }
  const born = new WeakMap();
  window.__sync = () => { // CSS animations follow the virtual clock
    const now = performance.now();
    for (const an of document.getAnimations()) {
      if (an.timeline !== document.timeline) continue;
      if (!born.has(an)) born.set(an, now);
      an.pause();
      an.currentTime = now - born.get(an);
    }
  };
  window.__boxes = () => ["#nav", ".mega-word", ".tagline", "#stage", ".ww-frame", ".track", ".foot", "#intro .intro-char"].map((s) => {
    const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => +v.toFixed(2));
  });
  window.__banned = () => { // visible text that must never show: contact details or prices
    const bad = /whatsapp|@gmail|mailto:|\+\d{1,3}[\s-]?\d{3,}|[$₹€£]\s?\d/i, hits = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      if (!bad.test(n.textContent)) continue;
      const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
      if (b.width && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth) hits.push(n.textContent.trim().slice(0, 60));
    }
    return hits;
  };
  window.__labels = (on) => { // class and size tags on the biggest visible blocks; a fixed overlay, so it moves nothing
    document.getElementById("wf-labels")?.remove();
    if (!on) return;
    const box = document.createElement("div"); box.id = "wf-labels";
    const intro = document.getElementById("intro"); // while the opening covers the page, label only the opening
    const cand = [...document.querySelectorAll(intro ? "#intro .intro-wall, #intro .intro-word, #intro .intro-char, #intro button" : "header, section, h1, h2, h3, canvas, button, pre, figure, ul, .panel, .card, .ww-frame, .track > *")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width >= 150 && r.height >= 36 && r.bottom > 60 && r.top < innerHeight - 30 && r.right > 40 && r.left < innerWidth - 60)
      .sort((p, q) => q.r.width * q.r.height - p.r.width * p.r.height);
    const used = [];
    for (const { el, r } of cand) {
      const x = Math.max(6, r.left + 6), y = Math.max(84, r.top + 6);
      if (used.some(([ux, uy]) => Math.abs(ux - x) < 380 && Math.abs(uy - y) < 40)) continue;
      const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/)[0] : "";
      const i = document.createElement("i");
      i.textContent = `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : cls} ${Math.round(r.width)}×${Math.round(r.height)}`;
      i.style.left = `${Math.min(x, innerWidth - 400)}px`; i.style.top = `${Math.min(y, innerHeight - 40)}px`;
      box.append(i); used.push([x, y]);
      if (used.length >= 6) break;
    }
    document.body.append(box);
  };
};

// run-all-compositor-stages-before-draw: a screenshot waits for every tile to be painted (a half-painted wall showed once)
const browser = await chromium.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--run-all-compositor-stages-before-draw", "--disable-checker-imaging", "--force-color-profile=srgb"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1174 }, deviceScaleFactor: 1.5, reducedMotion: "no-preference" });
await ctx.clock.install({ time: new Date("2026-12-27T09:00:00Z") });
await ctx.clock.pauseAt(new Date("2026-12-27T09:00:01Z")); // install alone lets time run during the load; the intro would be over
await ctx.addInitScript(INIT, [VIEW, WF_CSS]);
const page = await ctx.newPage();
await page.mouse.move(720, 1160);
for (let tryNo = 1; ; tryNo++) { // a dropped connection now and then shouldn't cost a 20-minute run
  try {
    await page.goto(URL, { waitUntil: "load", timeout: 120000 });
    // a reset connection can also drop just the stylesheet or a script: check the page really is the styled site
    const ok = await page.evaluate(() => getComputedStyle(document.body).marginTop === "0px" && !!document.getElementById("intro") &&
      document.getElementById("stage")?.getBoundingClientRect().width === innerWidth);
    if (!ok) throw new Error("page loaded without its stylesheet or scripts");
    break;
  }
  catch (e) { if (tryNo >= 4) throw e; console.error(`load failed (${e.message.split("\n")[0]}), retrying`); await new Promise((r) => setTimeout(r, 3000 * tryNo)); }
}
// every picture loads now, before frame 0, so neither pass sees one arrive late
await page.evaluate(async () => {
  for (const im of document.images) im.loading = "eager";
  await Promise.all([...document.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; }))));
  await document.fonts.ready;
});

const log = [];
let f = 0; // kept-frame index
for (const seg of SEGMENTS) {
  for (let k = 0; k < seg.frames && f < STOP; k++) {
    const t = seg.frames > 1 ? k / (seg.frames - 1) : 0;
    const [mx, my] = seg.mouse(t);
    await page.mouse.move(mx, my);
    const y = await page.evaluate((s) => { window.scrollTo({ top: s, behavior: "instant" }); window.dispatchEvent(new Event("scroll")); return window.scrollY; }, seg.scroll(t));
    await page.clock.runFor(1000 / FPS);
    await page.screenshot({ clip: { x: 0, y: 0, width: 2, height: 2 } }); // a real frame: scroll and intersection events land now
    await page.evaluate(() => window.__sync());
    if (seg.kind !== "capture") continue;
    if (!ONLY || ONLY.has(f)) {
      const name = String(f).padStart(4, "0") + ".jpg";
      const boxes = await page.evaluate(() => window.__boxes());
      const banned = await page.evaluate(() => window.__banned());
      if (VIEW === "B") await page.evaluate(() => window.__labels(true));
      await page.screenshot({ path: join(OUT, VIEW, name), type: "jpeg", quality: 93 });
      if (VIEW === "B") await page.evaluate(() => window.__labels(false));
      log.push({ f, shot: seg.shot, scrollY: y, mouse: [mx, my].map(Math.round), boxes, banned });
      if (f % 30 === 0 || ONLY) console.log(`${VIEW} frame ${f} shot ${seg.shot} scrollY ${Math.round(y)} banned ${banned.length}`);
    }
    f++;
  }
}
writeFileSync(join(OUT, `capture-${VIEW}.json`), JSON.stringify(log));
await browser.close();
console.log(`${VIEW}: kept ${log.length} frames in ${OUT}`);
