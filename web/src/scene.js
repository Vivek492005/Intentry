/**
 * The landing page's 3D scene: one cloud of ink particles that re-forms itself as you scroll through the product's
 * three steps. No cards, no text: shapes only.
 *   stage 0  hero      a slowly breathing sphere: the project's intent, held in one place
 *   stage 1  remember  a quarter of the cloud peels off and settles into a ring in orbit: a new rule joins the ledger
 *   stage 2  deliver   the cloud stretches into a narrowing helix that flows into a small node, the agent; the rules
 *                      that matter for the task light up blue on the way
 *   stage 3  verify    the cloud lays flat as a diff, a scan line sweeps across it; one patch turns red (a new
 *                      dependency), then green once it is undone
 *   stage 4  outro     back to the sphere
 * The page calls setStage(p) with a continuous 0..4. All shapes live in vertex attributes and the morph runs on the
 * GPU, with a per-particle delay so the cloud flows from one shape to the next rather than sliding as one block.
 *
 * Placement: the page reports the free area (setFrame, in fractions of the viewport); the cloud is moved and scaled
 * to fill it.
 */
import {
  BufferAttribute, BufferGeometry, Color, Group, NormalBlending, PerspectiveCamera, Points, Scene,
  ShaderMaterial, SRGBColorSpace, WebGLRenderer,
} from "three";

const INK = new Color("#1f1c17");
const ACCENT = new Color("#2c55b8");
const FAIL = new Color("#c23b22");
const OK = new Color("#2f7d4a");

const N = 5200;
const FOV = 34, CAM_Z = 7.2;

/* ---------- shapes (positions in a box of about ±1.7) ---------- */
function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function buildGeometry() {
  const r = rand(20261214);
  const sphere = new Float32Array(N * 3), orbit = new Float32Array(N * 3), grid = new Float32Array(N * 3);
  const flow = new Float32Array(N * 3); // helix parameters: start offset, angle, radial jitter
  const seed = new Float32Array(N * 4); // delay, selected-for-delivery, twinkle phase, far-away start
  const golden = Math.PI * (3 - Math.sqrt(5));
  const cols = 88, rows = Math.ceil(N / cols);
  for (let i = 0; i < N; i++) {
    // sphere: a Fibonacci lattice, lightly jittered so it reads as particles, not a mesh
    const y = 1 - (i / (N - 1)) * 2, rad = Math.sqrt(1 - y * y), th = golden * i, j = 1 + (r() - 0.5) * 0.06;
    sphere.set([Math.cos(th) * rad * j, y * j, Math.sin(th) * rad * j], i * 3);
    // orbit: three quarters stay on a smaller sphere, the rest settle into a tilted ring
    if (i % 4 === 0) {
      const a = r() * Math.PI * 2, rr = 1.55 + (r() - 0.5) * 0.12, h = (r() - 0.5) * 0.05;
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const tilt = 0.42; // radians about x
      orbit.set([x, h * Math.cos(tilt) - z * Math.sin(tilt), h * Math.sin(tilt) + z * Math.cos(tilt)], i * 3);
    } else {
      orbit.set([sphere[i * 3] * 0.82, sphere[i * 3 + 1] * 0.82, sphere[i * 3 + 2] * 0.82], i * 3);
    }
    // flow: parameters only; the shader animates them along the helix
    flow.set([r(), r() * Math.PI * 2, 0.75 + r() * 0.5], i * 3);
    // grid: a flat sheet, rows of the diff
    const c = i % cols, row = Math.floor(i / cols);
    grid.set([(c / (cols - 1) - 0.5) * 3.4, (r() - 0.5) * 0.02, (row / (rows - 1) - 0.5) * 2.2], i * 3);
    seed.set([r(), r() < 0.3 ? 1 : 0, r() * Math.PI * 2, r()], i * 4);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(sphere, 3));
  g.setAttribute("aOrbit", new BufferAttribute(orbit, 3));
  g.setAttribute("aFlow", new BufferAttribute(flow, 3));
  g.setAttribute("aGrid", new BufferAttribute(grid, 3));
  g.setAttribute("aSeed", new BufferAttribute(seed, 4));
  g.boundingSphere = null;
  g.computeBoundingSphere();
  g.boundingSphere.radius = 3; // the shader moves points far from the stored sphere; never cull them
  return g;
}

const VERT = /* glsl */ `
  attribute vec3 aOrbit; attribute vec3 aFlow; attribute vec3 aGrid; attribute vec4 aSeed;
  uniform float uStage, uTime, uIntro, uSize, uPixel;
  varying vec3 vColor; varying float vAlpha;
  uniform vec3 uInk, uAccent, uFail, uOk;

  vec3 flowPos(vec3 f) {
    float s = fract(f.x + uTime * 0.07);
    float x = mix(-1.55, 1.55, s);
    float rad = mix(0.95, 0.05, pow(s, 0.8)) * f.z;
    float a = f.y + s * 9.0 + uTime * 0.6;
    return vec3(x, cos(a) * rad, sin(a) * rad);
  }
  // shape k: 0 sphere, 1 orbit, 2 flow, 3 grid, 4 sphere again
  vec3 shapeAt(float k) {
    if (k < 0.5) return position;
    if (k < 1.5) return aOrbit;
    if (k < 2.5) return flowPos(aFlow);
    if (k < 3.5) return aGrid;
    return position;
  }
  void main() {
    float p = clamp(uStage, 0.0, 4.0);
    float k = floor(p), f = p - k;
    float d = aSeed.x * 0.45;
    float t = smoothstep(d, d + 0.55, f);
    vec3 pos = mix(shapeAt(k), shapeAt(min(k + 1.0, 4.0)), t);

    // breathing and drift, so the cloud is never still
    float breathe = 1.0 + 0.025 * sin(uTime * 1.3 + aSeed.z);
    pos *= breathe;
    pos += 0.018 * vec3(sin(uTime * 0.9 + aSeed.z * 3.0), cos(uTime * 1.1 + aSeed.z * 5.0), sin(uTime * 0.7 + aSeed.z * 7.0));

    // weights of each stage, for colour
    float wDeliver = 1.0 - clamp(abs(p - 2.0) * 1.4, 0.0, 1.0);
    float wVerify = 1.0 - clamp(abs(p - 3.0) * 1.6, 0.0, 1.0);

    // verify: a scan line crosses the sheet; points near it lift; a patch fails, then passes once fixed
    float local = clamp((p - 2.55) / 0.95, 0.0, 1.0);
    float scanX = mix(-1.9, 1.9, clamp(local / 0.7, 0.0, 1.0));
    float near = exp(-pow((aGrid.x - scanX) * 5.0, 2.0)) * wVerify;
    pos.y += near * 0.16;
    vec2 hit = vec2(0.55, -0.25);
    float inPatch = step(length((aGrid.xz - hit) * vec2(1.0, 1.4)), 0.34) * wVerify;
    float scanned = step(hit.x, scanX);
    float fixedState = step(0.78, local);

    vec3 col = uInk;
    col = mix(col, uAccent, aSeed.y * wDeliver * 0.95);
    col = mix(col, uAccent, near * 0.8);
    col = mix(col, mix(uFail, uOk, fixedState), inPatch * scanned);

    // draw-in: every particle flies in from far away on load
    float e = smoothstep(aSeed.w * 0.5, aSeed.w * 0.5 + 0.5, uIntro);
    vec3 far = normalize(vec3(aSeed.z - 3.14, aSeed.w - 0.5, aSeed.x - 0.5) + 0.001) * (4.0 + aSeed.w * 3.0);
    pos = mix(far, pos, e);

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    float big = 1.0 + inPatch * scanned * 0.9 + near * 0.6 + aSeed.y * wDeliver * 0.5;
    gl_PointSize = uSize * uPixel * big * (6.0 / -mv.z);
    vColor = col;
    vAlpha = e * (0.55 + 0.35 * sin(uTime * 2.0 + aSeed.z) * 0.3 + 0.25 * (inPatch * scanned + near + aSeed.y * wDeliver));
  }
`;
const FRAG = /* glsl */ `
  varying vec3 vColor; varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    float edge = smoothstep(0.5, 0.36, r);
    gl_FragColor = vec4(vColor, vAlpha * edge);
  }
`;

export function createScene(canvas, { reducedMotion = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 60);
  camera.position.set(0, 0, CAM_Z);

  const uniforms = {
    uStage: { value: 0 }, uTime: { value: 0 }, uIntro: { value: reducedMotion ? 1 : 0 }, uSize: { value: 2.3 }, uPixel: { value: 1 },
    uInk: { value: INK }, uAccent: { value: ACCENT }, uFail: { value: FAIL }, uOk: { value: OK },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, blending: NormalBlending });
  const cloud = new Points(buildGeometry(), material);
  const tiltGroup = new Group(), group = new Group();
  tiltGroup.add(cloud); group.add(tiltGroup); scene.add(group);

  const state = { stage: 0, shown: 0 };
  const fit = { cx: 0.75, cy: 0.5, width: 0.35, height: 0.7 };
  const place = { x: 0, y: 0, s: 1, ready: false };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let active = true, raf = 0, last = performance.now(), t0 = last, time = 0;

  window.addEventListener("pointermove", (e) => { pointer.x = e.clientX / window.innerWidth - 0.5; pointer.y = e.clientY / window.innerHeight - 0.5; }, { passive: true });

  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    uniforms.uPixel.value = dpr * Math.min(1.25, Math.max(0.8, h / 900));
  }

  /** Where the cloud should sit and how big, from the free area the page reported. */
  function target() {
    const visH = 2 * CAM_Z * Math.tan((FOV * Math.PI) / 360), visW = visH * camera.aspect;
    const size = Math.min(fit.width * visW, fit.height * visH);
    return { x: (fit.cx - 0.5) * visW, y: (0.5 - fit.cy) * visH, s: size / 3.7 };
  }

  function update(dt, snap) {
    const k = snap ? 1 : 1 - Math.pow(0.02, dt);
    state.shown += (state.stage - state.shown) * (snap ? 1 : 1 - Math.pow(0.004, dt));
    uniforms.uStage.value = state.shown;
    const tg = target();
    if (!place.ready || snap) { Object.assign(place, tg, { ready: true }); }
    place.x += (tg.x - place.x) * k; place.y += (tg.y - place.y) * k; place.s += (tg.s - place.s) * k;
    group.position.set(place.x, place.y, 0);
    group.scale.setScalar(place.s);
    // the grid stage tips the sheet towards the viewer; the others turn slowly and follow the pointer
    const flat = 1 - Math.min(1, Math.abs(state.shown - 3) * 1.4);
    const stream = 1 - Math.min(1, Math.abs(state.shown - 2) * 1.4);
    pointer.sx += (pointer.x - pointer.sx) * (snap ? 1 : 1 - Math.pow(0.05, dt));
    pointer.sy += (pointer.y - pointer.sy) * (snap ? 1 : 1 - Math.pow(0.05, dt));
    tiltGroup.rotation.x = 0.18 + flat * 0.62 + pointer.sy * 0.35;
    tiltGroup.rotation.z = -stream * 0.12;
    cloud.rotation.y = reducedMotion ? 0.4 : (time * 0.12) * (1 - flat) * (1 - stream) + pointer.sx * 0.5;
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    uniforms.uTime.value = time;
    if (!reducedMotion) uniforms.uIntro.value = Math.min(1, (now - t0) / 1800);
    update(dt, false);
    renderer.render(scene, camera);
    if (active && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function renderOnce() {
    update(0, true);
    renderer.render(scene, camera);
  }
  function start() { if (!raf && active) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !reducedMotion) start(); });

  resize();
  window.addEventListener("resize", () => { resize(); if (reducedMotion) renderOnce(); });
  if (reducedMotion) renderOnce(); else start();

  return {
    setFrame(f) { Object.assign(fit, f); if (reducedMotion) renderOnce(); },
    setStage(p) { state.stage = p; if (reducedMotion) { state.shown = p; renderOnce(); } },
    setActive(on) {
      if (on === active) return;
      active = on;
      if (!on) { cancelAnimationFrame(raf); raf = 0; } else if (reducedMotion) renderOnce(); else start();
    },
    dispose() { cancelAnimationFrame(raf); renderer.dispose(); },
  };
}
