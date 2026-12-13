// Intentry landing page. The 3D scene (assets/scene.js) and smooth scrolling (assets/smooth.js) are built from web/src
// and loaded after the page is readable. Every effect has a still fallback: small screens, reduced motion, no WebGL.
import { playIntro } from "./intro.js";

const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wide = window.matchMedia("(min-width: 901px)");
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const root = document.documentElement;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const motion = () => wide.matches && !reduce;

/* ---------- words rise out of a mask ---------- */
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
      else if (child.nodeName !== "BR" && child.nodeName !== "CODE") walk(child);
    }
  };
  walk(el);
}
$$(".split, .lines").forEach(splitWords);
const linesIO = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); linesIO.unobserve(e.target); }
}, { threshold: 0.2, rootMargin: "0px 0px -6% 0px" });
$$(".lines").forEach((el) => linesIO.observe(el));

/* ---------- hero: the wordmark is sized to its column, then its letters grow out of bars ---------- */
const mega = $(".mega-word"), megaLetters = $$(".mega-word b"), heroInner = $(".hero-inner");
megaLetters.forEach((b, i) => b.style.setProperty("--i", i));
function fitMega() {
  mega.style.setProperty("--mega-size", "100px");
  mega.style.justifyContent = "flex-start";
  const natural = megaLetters.reduce((w, b) => w + b.getBoundingClientRect().width, 0);
  mega.style.justifyContent = "";
  const byWidth = (heroInner.clientWidth / Math.max(1, natural)) * 100 * 0.985;
  const byHeight = (window.innerHeight * (wide.matches ? 0.5 : 0.24)) / 0.78;
  mega.style.setProperty("--mega-size", `${Math.min(byWidth, byHeight).toFixed(1)}px`);
}
const showHero = () => { root.classList.add("hero-in"); $(".tagline").classList.add("in"); };
playIntro().then(() => {
  requestAnimationFrame(() => requestAnimationFrame(showHero));
  setTimeout(showHero, 400); // rAF does not run in a background tab; never leave the hero hidden
});

/* ---------- the big wordmark shrinks into the nav as you leave the hero ---------- */
const nav = $("#nav"), brandWord = $(".brand-word");
let megaHome = null; // the wordmark's resting box in page coordinates
function measureMega() {
  mega.style.transform = "";
  const r = mega.getBoundingClientRect();
  megaHome = { left: r.left, top: r.top + window.scrollY, height: r.height };
}
function updateMega() {
  const on = motion() && megaHome;
  if (!on) { mega.style.transform = ""; mega.style.opacity = ""; root.classList.remove("mega-on"); return; }
  const p = clamp(window.scrollY / (window.innerHeight * 0.62));
  const t = easeInOut(p);
  const b = brandWord.getBoundingClientRect();
  const s = lerp(1, b.height / megaHome.height, t);
  const x = lerp(0, b.left - megaHome.left, t);
  const y = lerp(0, b.top - (megaHome.top - window.scrollY), t);
  mega.style.transform = p > 0 ? `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(4)})` : "";
  const handed = p >= 1;
  mega.style.opacity = handed ? "0" : "";
  root.classList.toggle("mega-on", !handed);
}
const onNav = () => nav.classList.toggle("scrolled", window.scrollY > 24 && !root.classList.contains("mega-on"));

/* ---------- copy ---------- */
const copy = $("#copy"), copyLabel = $("#copy-label");
copy.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText("npm install -g intentry"); copyLabel.textContent = "Copied"; copy.classList.add("copied"); }
  catch { copyLabel.textContent = "Select"; }
  setTimeout(() => { copyLabel.textContent = "Copy"; copy.classList.remove("copied"); }, 1600);
});

/* ---------- reveals ---------- */
const revealTargets = [".band .demo > *", "#features .num", "#features .oneliner", "#research .research > div > *:not(.lines)", ".final .cta"];
for (const sel of revealTargets) $$(sel).forEach((el, i) => { el.classList.add("reveal"); el.style.setProperty("--d", String(i % 6)); });
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
}, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
$$(".reveal").forEach((el) => io.observe(el));
const chapterIO = new IntersectionObserver((entries) => {
  for (const e of entries) e.target.classList.toggle("in", e.isIntersecting);
}, { threshold: 0.35 });
$$(".chapter").forEach((el) => chapterIO.observe(el));

/* ---------- counters ---------- */
const countIO = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    countIO.unobserve(e.target);
    const el = e.target, to = Number(el.dataset.count);
    if (reduce) { el.textContent = String(to); continue; }
    const t0 = performance.now(), dur = 1200;
    const step = (now) => { const t = clamp((now - t0) / dur); el.textContent = String(Math.round(to * easeOut(t))); if (t < 1) requestAnimationFrame(step); };
    el.textContent = "0";
    requestAnimationFrame(step);
  }
}, { threshold: 0.6 });
$$("[data-count]").forEach((el) => countIO.observe(el));

/* ---------- works with: pinned, one integration per screen, the section takes its colour ---------- */
const wwSection = $("#works"), wwSpace = $(".ww-space"), wwItems = $$(".ww-items li"), wwFrame = $(".ww-frame"), wwCount = $(".ww-count");
const wwSnips = wwItems.map((li) => { const s = li.querySelector(".ww-snip").cloneNode(true); wwFrame.append(s); return s; });
let wwIndex = -1;
function setWorks(i) {
  if (i === wwIndex) return;
  wwIndex = i;
  wwSection.style.setProperty("--ww-bg", wwItems[i].dataset.tone);
  wwItems.forEach((li, k) => li.classList.toggle("on", k === i));
  wwSnips.forEach((s, k) => s.classList.toggle("on", k === i));
  wwCount.textContent = `${String(i + 1).padStart(2, "0")} / ${String(wwItems.length).padStart(2, "0")}`;
}
function layoutWorks() {
  const on = motion();
  root.classList.toggle("ww-pinned", on);
  wwSpace.style.height = on ? `${window.innerHeight * (wwItems.length * 0.8 + 1)}px` : "";
  if (!on) { wwSection.style.removeProperty("--ww-bg"); wwIndex = -1; }
  updateWorks();
}
function updateWorks() {
  if (!root.classList.contains("ww-pinned")) return;
  const span = wwSpace.offsetHeight - window.innerHeight;
  const p = clamp(-wwSpace.getBoundingClientRect().top / Math.max(1, span));
  setWorks(Math.min(wwItems.length - 1, Math.floor(p * wwItems.length)));
}
setWorks(0);

/* ---------- features: pinned horizontal gallery on wide screens; a native swipe list otherwise ---------- */
const pinSpace = $(".pin-space"), track = $(".feats.track"), panels = $$(".feats.track li"), cardArt = $$(".feats.track .card-media pre");
const galBar = $(".gal-bar"), galCount = $(".gal-count");
let pinDist = 0;
function setGalleryProgress(p) {
  galBar.style.setProperty("--p", p.toFixed(4));
  galCount.textContent = `${String(1 + Math.round(p * (panels.length - 1))).padStart(2, "0")} / ${String(panels.length).padStart(2, "0")}`;
}
/** Pin when there is room and motion is welcome; the section then gets exactly as much scroll as the track is wide. */
function layoutGallery() {
  const on = motion();
  root.classList.toggle("pinned", on);
  if (!on) { pinSpace.style.height = ""; track.style.transform = ""; panels.forEach((el) => { el.style.transform = ""; }); cardArt.forEach((a) => { a.style.transform = ""; }); return; }
  track.style.transform = "";
  pinDist = Math.max(0, track.scrollWidth - window.innerWidth);
  pinSpace.style.height = `${window.innerHeight + pinDist}px`;
  updateGallery();
}
function updateGallery() {
  if (!root.classList.contains("pinned")) return;
  const p = clamp(-pinSpace.getBoundingClientRect().top / Math.max(1, pinDist));
  track.style.transform = `translate3d(${(-p * pinDist).toFixed(1)}px,0,0)`;
  const vw = window.innerWidth;
  panels.forEach((el, k) => {
    const left = el.offsetLeft - p * pinDist;
    // each card rises and straightens as it slides in from the right edge
    const t = 1 - easeOut(clamp((vw * 1.02 - left) / (vw * 0.32)));
    el.style.transform = t > 0.001 ? `translate3d(0,${(t * 80).toFixed(1)}px,0) rotate(${(t * 5).toFixed(2)}deg)` : "";
    // and its picture drifts slower than the card: a window onto something behind it
    const off = (left + el.offsetWidth / 2 - vw / 2) / vw;
    cardArt[k].style.transform = `translate3d(${(off * -9).toFixed(2)}%,0,0)`;
  });
  setGalleryProgress(p);
}
track.addEventListener("scroll", () => setGalleryProgress(clamp(track.scrollLeft / Math.max(1, track.scrollWidth - track.clientWidth))), { passive: true });

/* ---------- releases: list reveal, a preview that follows the cursor, the logo extruded in 3D ---------- */
const releases = $("#releases"), relList = $(".rel-list"), peek = $(".peek");
$$(".rel-list li").forEach((li, i) => li.style.setProperty("--d", String(i)));
new IntersectionObserver(([e], obs) => { if (e.isIntersecting) { relList.classList.add("in"); obs.disconnect(); } }, { threshold: 0.2 }).observe(relList);
if (finePointer) {
  let px = 0, py = 0, tx = 0, ty = 0, raf = 0;
  const follow = () => {
    px = lerp(px, tx, 0.18); py = lerp(py, ty, 0.18);
    peek.style.transform = `translate3d(${(px + 18).toFixed(1)}px,${(py + 18).toFixed(1)}px,0)`;
    raf = Math.abs(px - tx) + Math.abs(py - ty) > 0.3 ? requestAnimationFrame(follow) : 0;
  };
  relList.addEventListener("pointermove", (e) => {
    const a = e.target.closest("a[data-peek]");
    if (!a) return;
    if (peek.textContent !== a.dataset.peek) peek.textContent = a.dataset.peek;
    if (!peek.classList.contains("on")) { px = e.clientX; py = e.clientY; }
    tx = e.clientX; ty = e.clientY;
    peek.classList.add("on");
    if (!raf) raf = requestAnimationFrame(follow);
  });
  relList.addEventListener("pointerleave", () => peek.classList.remove("on"));
}
const logo3d = $(".logo3d"), logoSpin = $(".logo3d-spin");
const LOGO = '<path d="M3 15.5 12 20l9-4.5M3 11.5 12 16l9-4.5M12 3 3 7.5 12 12l9-4.5z" fill="none" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>';
const LAYERS = 18;
for (let k = 0; k < LAYERS; k++) {
  // back layers darker, the front face in the accent: a solid, extruded mark from flat copies
  const shade = k === LAYERS - 1 ? "#6f93ff" : `hsl(36 10% ${12 + (k / LAYERS) * 34}%)`;
  logoSpin.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 24 24" style="transform:translateZ(${(k - LAYERS / 2) * 1.6}px)" stroke="${shade}">${LOGO}</svg>`);
}
let tiltX = 0, tiltY = 0;
if (finePointer && !reduce) releases.addEventListener("pointermove", (e) => {
  tiltY = (e.clientX / window.innerWidth - 0.5) * 24; tiltX = (e.clientY / window.innerHeight - 0.5) * -16;
});
function updateReleases() {
  const r = releases.getBoundingClientRect();
  const p = clamp((window.innerHeight - r.top) / (r.height + window.innerHeight));
  const travel = Math.max(0, r.height - logo3d.offsetHeight);
  logo3d.style.transform = `translate3d(0,${(travel * clamp(p * 1.25 - 0.1)).toFixed(1)}px,0)`;
  logoSpin.style.transform = reduce ? "rotateX(14deg) rotateY(-28deg)" : `rotateX(${(16 - p * 34 + tiltX).toFixed(2)}deg) rotateY(${(-120 + p * 300 + tiltY).toFixed(2)}deg)`;
}

/* ---------- footer: the wordmark climbs out of the bottom edge as you arrive ---------- */
const foot = $(".foot"), footLetters = $$(".foot-mark span");
function updateFoot() {
  if (reduce) return;
  const r = foot.getBoundingClientRect();
  const p = clamp((window.innerHeight - r.top) / r.height);
  footLetters.forEach((s, i) => {
    const t = easeOut(clamp(p * 1.5 - 0.35 - i * 0.045));
    s.style.setProperty("--y", `${((1 - t) * 70).toFixed(1)}%`);
  });
}

/* ---------- scroll -> stage ---------- */
const stages = $$("[data-stage]");
const rail = $(".rail"), railFill = $(".rail i"), railMarks = $$(".rail b");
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
  updateMega();
  onNav();
  updateWorks();
  updateGallery();
  updateReleases();
  updateFoot();
  const p = stageNow();
  rail.classList.toggle("on", p > 0.6 && p < 3.6);
  railFill.parentElement.style.setProperty("--p", String(clamp((p - 1) / 2)));
  railMarks.forEach((b) => b.classList.toggle("on", p >= Number(b.dataset.n) - 0.4));
  if (scene) { scene.setStage(p); scene.setActive(p < 4.7); }
}
window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
/** Tell the scene where to draw: the tinted block on the right on wide screens, the top of the screen on narrow ones. */
function onLayout() {
  if (!scene) return;
  const W = window.innerWidth;
  if (W > 900) {
    const left = W * 0.62 + 12, right = W - Math.max(24, W * 0.03);
    scene.setFrame({ cx: (left + right) / 2 / W, cy: 0.52, width: (right - left) / W, height: 0.72 });
  } else {
    scene.setFrame({ cx: 0.5, cy: 0.23, width: 0.88, height: 0.32 });
  }
}
function layoutAll() {
  fitMega();
  measureMega();
  layoutWorks();
  layoutGallery();
  onLayout();
  onScroll();
}
window.addEventListener("resize", layoutAll);
wide.addEventListener("change", layoutAll);
layoutAll();
document.fonts?.ready.then(layoutAll);

/* ---------- smooth, inertial scrolling (wide screens with motion only; touch keeps its native feel) ---------- */
async function loadSmooth() {
  if (!motion() || !finePointer) return;
  try {
    const { Lenis } = await import("./assets/smooth.js");
    const lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 1, anchors: true });
    const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  } catch (err) {
    console.warn("smooth scrolling unavailable:", err);
  }
}
loadSmooth();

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
