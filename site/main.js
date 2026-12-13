// Intentry landing page. The 3D scene (assets/scene.js, built from web/src/scene.js) is loaded after the page is readable.
import { playIntro } from "./intro.js";

const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/* ---------- headline: split into words for the rise-in ---------- */
function splitWords(el) {
  let i = 0;
  const wrap = (text) => {
    const frag = document.createDocumentFragment();
    for (const part of text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { frag.append(" "); continue; }
      const w = document.createElement("span"); w.className = "w";
      const inner = document.createElement("span"); inner.textContent = part; inner.style.setProperty("--i", i++);
      w.append(inner); frag.append(w);
    }
    return frag;
  };
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) child.replaceWith(wrap(child.textContent));
      else if (child.nodeName !== "BR") walk(child);
    }
  };
  walk(el);
}
const h1 = $("h1.split");
splitWords(h1);
const showHero = () => { h1.classList.add("in"); $(".hero").classList.add("in"); };
// the opening intro (if it plays) uncovers the page first; the headline rises as the wall leaves
playIntro().then(() => {
  requestAnimationFrame(() => requestAnimationFrame(showHero));
  setTimeout(showHero, 400); // rAF does not run in a background tab; never leave the headline hidden
});

/* ---------- nav ---------- */
const nav = $("#nav");
const onNav = () => nav.classList.toggle("scrolled", window.scrollY > 24);
onNav();
window.addEventListener("scroll", onNav, { passive: true });

/* ---------- copy ---------- */
const copy = $("#copy"), copyLabel = $("#copy-label");
copy.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("npm install -g intentry"); copyLabel.textContent = "Copied"; copy.classList.add("copied"); }
  catch { copyLabel.textContent = "Select"; }
  setTimeout(() => { copyLabel.textContent = "Copy"; copy.classList.remove("copied"); }, 1600);
});

/* ---------- reveals ---------- */
const revealTargets = [".band .demo > *", "#features .head", "#features .oneliner", "#research .research > div > *", ".final .wrap > *"];
for (const sel of revealTargets) $$(sel).forEach((el, i) => { el.classList.add("reveal"); el.style.setProperty("--d", String(i % 6)); });
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
}, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
$$(".reveal").forEach((el) => io.observe(el));
const chapterIO = new IntersectionObserver((entries) => {
  for (const e of entries) e.target.classList.toggle("in", e.isIntersecting);
}, { threshold: 0.35 });
$$(".chapter").forEach((el) => chapterIO.observe(el));

/* ---------- feature spotlight ---------- */
$$(".feats li").forEach((li) => li.addEventListener("pointermove", (e) => {
  const r = li.getBoundingClientRect();
  li.style.setProperty("--mx", `${e.clientX - r.left}px`);
  li.style.setProperty("--my", `${e.clientY - r.top}px`);
}));

/* ---------- counters ---------- */
const countIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    countIO.unobserve(e.target);
    const el = e.target, to = Number(el.dataset.count);
    if (reduce) { el.textContent = String(to); continue; }
    const t0 = performance.now(), dur = 1100;
    const step = (now) => { const t = clamp((now - t0) / dur); el.textContent = String(Math.round(to * (1 - Math.pow(1 - t, 3)))); if (t < 1) requestAnimationFrame(step); };
    el.textContent = "0";
    requestAnimationFrame(step);
  }
}, { threshold: 0.6 });
$$("[data-count]").forEach((el) => countIO.observe(el));

/* ---------- scroll -> stage ---------- */
const stages = $$("[data-stage]");
const rail = $(".rail"), railFill = $(".rail i"), railMarks = $$(".rail b");
/* ---------- features: pinned horizontal gallery on wide screens; a native swipe list otherwise ---------- */
const pinSpace = $(".pin-space"), track = $(".feats.track"), panels = $$(".feats.track li");
const galBar = $(".gal-bar"), galCount = $(".gal-count");
const wide = window.matchMedia("(min-width: 901px)");
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
let pinDist = 0;
function setGalleryProgress(p) {
  galBar.style.setProperty("--p", p.toFixed(4));
  galCount.textContent = `${String(1 + Math.round(p * (panels.length - 1))).padStart(2, "0")} / ${String(panels.length).padStart(2, "0")}`;
}
/** Pin when there is room and motion is welcome; the section then gets exactly as much scroll as the track is wide. */
function layoutGallery() {
  const on = wide.matches && !reduce;
  document.documentElement.classList.toggle("pinned", on);
  if (!on) { pinSpace.style.height = ""; track.style.transform = ""; panels.forEach((el) => { el.style.transform = ""; }); return; }
  track.style.transform = "";
  pinDist = Math.max(0, track.scrollWidth - window.innerWidth);
  pinSpace.style.height = `${window.innerHeight + pinDist}px`;
  updateGallery();
}
function updateGallery() {
  if (!document.documentElement.classList.contains("pinned")) return;
  const p = clamp(-pinSpace.getBoundingClientRect().top / Math.max(1, pinDist));
  track.style.transform = `translate3d(${(-p * pinDist).toFixed(1)}px,0,0)`;
  const vw = window.innerWidth;
  // each panel rises and straightens as it slides in from the right edge
  for (const el of panels) {
    const left = el.offsetLeft - p * pinDist;
    const t = 1 - easeOut(clamp((vw * 1.02 - left) / (vw * 0.32)));
    el.style.transform = t > 0.001 ? `translate3d(0,${(t * 70).toFixed(1)}px,0) rotate(${(t * 4).toFixed(2)}deg)` : "";
  }
  setGalleryProgress(p);
}
track.addEventListener("scroll", () => setGalleryProgress(clamp(track.scrollLeft / Math.max(1, track.scrollWidth - track.clientWidth))), { passive: true });
wide.addEventListener("change", () => { layoutGallery(); onScroll(); });
layoutGallery();
document.fonts?.ready.then(() => { layoutGallery(); });

/* ---------- closing wordmark ---------- */
const wordmark = $(".wordmark");
new IntersectionObserver(([e], obs) => { if (e.isIntersecting) { wordmark.classList.add("up"); obs.disconnect(); } }, { threshold: 0.35 }).observe(wordmark);

let scene = null, ticking = false;
function stageNow() {
  const mid = window.innerHeight / 2;
  const centres = stages.map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
  if (mid <= centres[0]) return 0;
  for (let k = 0; k < centres.length - 1; k++) {
    if (mid < centres[k + 1]) return k + (mid - centres[k]) / (centres[k + 1] - centres[k]);
  }
  return centres.length - 1 + clamp((mid - centres[centres.length - 1]) / window.innerHeight, 0, 1.5);
}
function onScroll() {
  ticking = false;
  updateGallery();
  const p = stageNow();
  rail.classList.toggle("on", p > 0.6 && p < 3.6);
  railFill.parentElement.style.setProperty("--p", String(clamp((p - 1) / 2)));
  railMarks.forEach((b) => b.classList.toggle("on", p >= Number(b.dataset.n) - 0.4));
  if (scene) { scene.setStage(p); scene.setActive(p < 4.7); }
}
window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
/** Tell the scene where the free space is: right of the text on wide screens, the top of the screen on narrow ones. */
function onLayout() {
  if (!scene) return;
  const W = window.innerWidth;
  if (W > 900) {
    // the right edge of the actual text (not of its box), so short lines leave room for the scene
    const textRight = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right; };
    const left = Math.max(...[".hero h1", ".hero .lead", ".panel"].map((sel) => textRight($(sel)))) + 16;
    // the free area right of the text, inside a margin; the scene measures itself and fills it
    const right = W - Math.max(28, W * 0.035);
    scene.setFrame({ cx: (left + right) / 2 / W, cy: 0.55, width: Math.max(0.2, (right - left) / W), height: 0.7 });
  } else {
    scene.setFrame({ cx: 0.5, cy: 0.24, width: 0.88, height: 0.3 });
  }
}
window.addEventListener("resize", () => { layoutGallery(); onLayout(); onScroll(); });
onScroll();

function webglOK() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}
async function loadScene() {
  if (!webglOK()) return;
  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); // label textures need the fonts
    const { createScene } = await import("./assets/scene.js");
    const canvas = $("#stage");
    scene = createScene(canvas, { reducedMotion: reduce });
    onLayout();
    onScroll();
    requestAnimationFrame(() => canvas.classList.add("ready"));
  } catch (err) {
    console.warn("3D scene unavailable:", err);
  }
}
if ("requestIdleCallback" in window) requestIdleCallback(loadScene, { timeout: 900 }); else setTimeout(loadScene, 200);

/* ---------- terminal demo (real CLI output) ---------- */
const term = $("#term");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const SCRIPT = [
  { cmd: 'intentry remember --type constraint "No new dependencies" --with-check' },
  { out: '<span class="c-ok">saved constraint ci_7337a647</span>\nattached check: no-new-deps (mentions not adding dependencies)' },
  { cmd: "# ...the agent fixes the bug, and quietly adds a package", comment: true },
  { cmd: "intentry verify --staged" },
  { out: '<span class="c-bad">FAIL</span>  [no-new-deps] No new dependencies  (ci_7337a647-970)\n        package.json: added left-pad\n\n<span class="c-dim">0 passed, 1 violated, 0 errors, 0 skipped</span>' },
  { cmd: "git restore --staged --worktree package.json && intentry verify --staged" },
  { out: '<span class="c-ok">PASS</span>  [no-new-deps] No new dependencies  (ci_7337a647-970)\n\n<span class="c-dim">1 passed, 0 violated, 0 errors, 0 skipped</span>' },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const line = (s) => (s.comment ? `<span class="c-dim">${esc(s.cmd)}</span>` : `<span class="c-p">$</span> ${esc(s.cmd)}`);
async function play() {
  if (reduce) { term.innerHTML = SCRIPT.map((s) => (s.cmd ? line(s) : s.out)).join("\n") + "\n"; return; }
  for (;;) {
    let html = "";
    for (const step of SCRIPT) {
      if (step.cmd) {
        const pre = step.comment ? '<span class="c-dim">' : '<span class="c-p">$</span> ', post = step.comment ? "</span>" : "";
        let typed = "";
        for (const ch of step.cmd) { typed += ch; term.innerHTML = `${html}${pre}${esc(typed)}${post}<span class="cursor"></span>`; await sleep(step.comment ? 16 : 24); }
        html += line(step) + "\n";
        await sleep(step.comment ? 450 : 350);
      } else {
        html += step.out + "\n\n";
        term.innerHTML = html + '<span class="cursor"></span>';
        await sleep(1500);
      }
    }
    await sleep(4000);
  }
}
new IntersectionObserver(([e], obs) => { if (e.isIntersecting) { obs.disconnect(); play(); } }, { threshold: 0.3 }).observe(term);
