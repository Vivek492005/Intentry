/**
 * The landing page's 3D "ledger": one slab per recorded rule, stacked.
 * Scroll drives it through the product's three steps:
 *   stage 0  hero      the ledger, slowly turning, following the pointer
 *   stage 1  remember  a new rule drops into the stack
 *   stage 2  deliver   the rules that matter for this task slide out and light up; a beam carries them to the agent
 *   stage 3  verify    a diff scans down the stack; the dependency rule fails, then passes after the fix
 *   stage 4  outro     the stack settles
 * The page calls setStage(p) with a continuous value 0..4; everything eases toward the targets that p implies.
 */
import {
  AdditiveBlending, AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight,
  DoubleSide, EdgesGeometry, Fog, GridHelper, Group, IcosahedronGeometry, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PointLight, Points, PointsMaterial,
  Raycaster, SRGBColorSpace, Scene, Vector2, Vector3, WebGLRenderer, ACESFilmicToneMapping, Line, LineDashedMaterial,
} from "three";

const ACCENT = new Color("#d8ff3e");
const FAIL = new Color("#ff4d3d");
const EDGE = new Color("#4a4f5a");
const EDGE_DIM = new Color("#1d2025");

const RULES = [
  ["constraint", "no new dependencies", true],
  ["decision", "postgres, not sqlite", false],
  ["constraint", "keep the public API stable", true],
  ["error", "ECONNRESET on retry → backoff", false],
  ["constraint", "never weaken a failing test", true],
  ["decision", "ESM only", false],
  ["constraint", "don't edit migrations/", false],
  ["task", "fix slug for accented input", false],
];
const NEW_RULE = ["constraint", "no network calls in tests", false];

const LOOK = new Vector3(0, 0.6, 0);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

function labelTexture(kind, text) {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 160;
  const g = c.getContext("2d");
  g.clearRect(0, 0, c.width, c.height);
  g.font = "500 40px 'Geist Mono', ui-monospace, monospace";
  g.fillStyle = kind === "constraint" ? "#d8ff3e" : kind === "error" ? "#ff8a7a" : "#8a909c";
  g.fillText(kind.toUpperCase(), 36, 62);
  g.font = "500 58px 'Geist', system-ui, sans-serif";
  g.fillStyle = "#eef0f3";
  g.fillText(text, 36, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function makeSlab([kind, text]) {
  const group = new Group();
  const geo = new BoxGeometry(2.9, 0.11, 1.5);
  // one material for the sides, a lighter one for the top face the label sits on (BoxGeometry face order: +x -x +y -y +z -z)
  const side = new MeshStandardMaterial({ color: "#121318", roughness: 0.5, metalness: 0.4, emissive: new Color(0), transparent: true });
  const topFace = new MeshStandardMaterial({ color: "#23262d", roughness: 0.55, metalness: 0.25, emissive: new Color(0), transparent: true });
  const body = new Mesh(geo, [side, side, topFace, side, side, side]);
  const edges = new LineSegments(new EdgesGeometry(geo), new LineBasicMaterial({ color: EDGE.clone(), transparent: true }));
  const label = new Mesh(new PlaneGeometry(2.7, 0.42), new MeshBasicMaterial({ map: labelTexture(kind, text), transparent: true, depthWrite: false }));
  label.rotation.x = -Math.PI / 2;
  label.position.set(0, 0.058, 0.36);
  group.add(body, edges, label);
  group.userData = { body, mats: [side, topFace], edges, label, kind, lift: 0, x: 0, y: 0, glow: 0, fail: 0, dim: 0 };
  return group;
}

export function createScene(canvas, { reducedMotion = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.fog = new Fog("#09090b", 10, 24);
  const camera = new PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 5.4, 10.5);

  scene.add(new AmbientLight("#9aa3b5", 0.35));
  const key = new DirectionalLight("#ffffff", 1.6);
  key.position.set(4, 8, 6);
  scene.add(key);
  const rim = new DirectionalLight("#7b8cff", 0.6);
  rim.position.set(-6, 3, -6);
  scene.add(rim);
  const pointer = new PointLight(ACCENT.getHex(), 6, 9, 1.6);
  pointer.position.set(0, 3, 3);
  scene.add(pointer);

  const grid = new GridHelper(60, 60, "#1b1e24", "#121418");
  grid.position.y = -1.6;
  scene.add(grid);

  // dust
  const N = 700, pos = new Float32Array(N * 3), speed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 26;
    pos[i * 3 + 1] = Math.random() * 9 - 1.5;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 18;
    speed[i] = 0.05 + Math.random() * 0.15;
  }
  const dustGeo = new BufferGeometry();
  dustGeo.setAttribute("position", new BufferAttribute(pos, 3));
  const dust = new Points(dustGeo, new PointsMaterial({ color: "#8a90a0", size: 0.022, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(dust);

  // the ledger
  const ledger = new Group();
  scene.add(ledger);
  const slabs = RULES.map((r) => { const s = makeSlab(r); s.userData.relevant = r[2]; ledger.add(s); return s; });
  const incoming = makeSlab(NEW_RULE);
  ledger.add(incoming);

  // the agent the rules are delivered to
  const agent = new Group();
  const core = new Mesh(new IcosahedronGeometry(0.34, 1), new MeshStandardMaterial({ color: "#16181c", roughness: 0.3, metalness: 0.7, emissive: ACCENT.clone(), emissiveIntensity: 0 }));
  const shell = new LineSegments(new EdgesGeometry(new IcosahedronGeometry(0.55, 1)), new LineBasicMaterial({ color: ACCENT.clone(), transparent: true, opacity: 0 }));
  agent.add(core, shell);
  ledger.add(agent);
  const beams = slabs.filter((s) => s.userData.relevant).map(() => {
    const g = new BufferGeometry().setFromPoints([new Vector3(), new Vector3()]);
    const l = new Line(g, new LineDashedMaterial({ color: ACCENT.getHex(), dashSize: 0.12, gapSize: 0.08, transparent: true, opacity: 0 }));
    ledger.add(l);
    return l;
  });

  // the diff that scans the stack
  const scan = new Mesh(new PlaneGeometry(3.6, 2.2), new MeshBasicMaterial({ color: ACCENT.clone(), transparent: true, opacity: 0, side: DoubleSide, blending: AdditiveBlending, depthWrite: false }));
  scan.rotation.x = -Math.PI / 2;
  ledger.add(scan);
  const scanEdge = new LineSegments(new EdgesGeometry(new PlaneGeometry(3.6, 2.2)), new LineBasicMaterial({ color: ACCENT.clone(), transparent: true, opacity: 0 }));
  scanEdge.rotation.x = -Math.PI / 2;
  ledger.add(scanEdge);

  const state = { stage: 0, shown: 0 };
  const mouse = new Vector2(0, 0), mouseEase = new Vector2(0, 0);
  const ray = new Raycaster();
  // frame: where on screen the ledger should sit, as fractions of the canvas (set by the page from its layout)
  const fit = { cx: 0.72, cy: 0.5, width: 0.5 };
  let active = true, hovered = null, wide = true, W = 1, H = 1, raf = 0, last = performance.now(), time = 0;

  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    wide = W > 900;
  }

  function onPointer(e) {
    mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  }

  function update(dt) {
    const p = state.stage;
    const k = reducedMotion ? 1 : 1 - Math.pow(0.0015, dt); // frame-rate independent easing
    state.shown += (p - state.shown) * k;
    const s = state.shown;
    mouseEase.lerp(mouse, reducedMotion ? 1 : 1 - Math.pow(0.02, dt));

    // s = which section is centred in the viewport: 0 hero, 1-3 the three chapters, 4 the terminal band
    const remember = ease(clamp((s - 0.25) / 0.75)), deliver = ease(clamp((s - 1.25) / 0.75));
    const verify = clamp((s - 2.4) / 1.0), outro = ease(clamp((s - 3.5) / 0.5));
    const deliverOn = deliver * (1 - ease(clamp((s - 2.35) / 0.4)));
    const spacing = lerp(lerp(0.42, 0.3, remember), 0.17, outro);

    // placement: fit the ledger (and the agent, when it shows) into the free part of the screen the page reports
    const dist = camera.position.distanceTo(LOOK);
    const visH = 2 * dist * Math.tan((camera.fov * Math.PI) / 360), visW = visH * camera.aspect;
    // the slabs alone are ~3.3 wide; while delivering, the agent to their right widens the group to ~5.2
    // during verify the scan plane and the red slab's halo add width and depth, and the stack sits nearer the camera
    const verifyOn = ease(clamp(verify / 0.3)) * (1 - outro);
    const span = lerp(lerp(3.3, 5.9, deliverOn), 4.3, verifyOn);
    // and it must fit vertically: the fanned hero stack is tall, the closed stack is not
    const tall = lerp(4.6, 3.2, remember) + verifyOn * 0.9;
    const scale = clamp(Math.min((fit.width * visW * 0.9) / span, (visH * 0.62) / tall), 0.6, 1.35);
    const tx = (fit.cx - 0.5) * visW - lerp(0, 1.0, deliverOn) * scale;
    const ty = (0.5 - fit.cy) * visH * 0.8 - tall * scale * 0.34;
    ledger.position.x += (tx - ledger.position.x) * k;
    ledger.position.y += (ty - ledger.position.y) * k;
    ledger.scale.setScalar(ledger.scale.x + (scale - ledger.scale.x) * k);

    const spin = reducedMotion ? 0 : time * 0.12;
    const settle = Math.max(deliver, clamp(verify * 3));
    ledger.rotation.y = lerp(-0.3 + Math.sin(spin) * 0.3, -0.18, settle * (1 - outro)) + mouseEase.x * 0.28 + outro * Math.sin(spin * 2) * 0.3;
    ledger.rotation.x = 0.06 + mouseEase.y * -0.08;

    const top = (slabs.length - 1) * spacing;
    // verify: the diff sweeps down (0 to 0.45), the dependency rule at the bottom fails (0.4 to 0.8), then passes after the fix
    const scanY = lerp(top + 0.9, -0.3, ease(clamp(verify / 0.45)));
    const scanning = clamp(Math.min(verify * 8, (0.95 - verify) * 8));

    slabs.forEach((slab, i) => {
      const u = slab.userData;
      const wave = reducedMotion ? 0 : Math.sin(time * 0.9 + i * 0.7) * 0.025 * (1 - settle);
      const targetLift = hovered === slab ? 0.12 : 0;
      u.lift += (targetLift - u.lift) * k;
      slab.position.y = i * spacing + wave + u.lift;
      const out = u.relevant ? deliverOn * 0.85 : 0;
      slab.position.x = out;
      const stair = (1 - remember) * 0.34;
      slab.position.z = -i * stair + (u.relevant ? -deliverOn * 0.15 : 0);
      const dim = deliverOn * (u.relevant ? 0 : 1);
      // verify: the dependency rule fails as the scan passes it, then passes after the fix (end of the stage)
      const failing = i === 0 && verify >= 0.4 && verify < 0.8 ? 1 : 0;
      const passed = i === 0 && verify >= 0.8 && s < 3.9 ? 1 : 0;
      u.fail += (failing - u.fail) * k;
      u.glow += ((u.relevant ? deliverOn : 0) + passed - u.glow) * k;
      u.dim += (dim - u.dim) * k;
      const edgeColor = EDGE.clone().lerp(EDGE_DIM, u.dim).lerp(ACCENT, Math.min(1, u.glow + (hovered === slab ? 0.5 : 0))).lerp(FAIL, u.fail);
      u.edges.material.color.copy(edgeColor);
      for (const m of u.mats) m.emissive.copy(FAIL).multiplyScalar(u.fail * 0.35).add(ACCENT.clone().multiplyScalar(u.glow * 0.03));
      u.label.material.opacity = 1 - u.dim * 0.75;
      for (const m of u.mats) m.opacity = 1 - u.dim * 0.35;
    });

    // remember: the new rule drops onto the stack
    const iu = incoming.userData;
    const landY = slabs.length * spacing;
    incoming.position.y = lerp(landY + 3.2, landY, remember);
    incoming.rotation.y = (1 - remember) * 0.9;
    const flash = remember * (1 - deliver);
    iu.edges.material.color.copy(EDGE).lerp(ACCENT, flash);
    iu.edges.material.opacity = iu.label.material.opacity = clamp(remember * 1.6);
    for (const m of iu.mats) { m.opacity = clamp(remember * 1.6); m.emissive.copy(ACCENT).multiplyScalar(flash * 0.022); }
    iu.dim += (deliverOn - iu.dim) * k;
    iu.label.material.opacity *= 1 - iu.dim * 0.75;

    // deliver: beams from the relevant rules to the agent
    agent.position.set(lerp(3.9, 3.15, deliver), top * 0.55, 0.3);
    agent.rotation.y += reducedMotion ? 0 : dt * 0.6;
    agent.rotation.x += reducedMotion ? 0 : dt * 0.25;
    shell.material.opacity = deliverOn * 0.9;
    core.material.emissiveIntensity = deliverOn * 0.22;
    agent.scale.setScalar(0.6 + deliverOn * 0.4);
    agent.visible = deliverOn > 0.01;
    let b = 0;
    slabs.forEach((slab) => {
      if (!slab.userData.relevant) return;
      const line = beams[b++];
      const from = new Vector3(slab.position.x + 1.45, slab.position.y, slab.position.z);
      line.geometry.setFromPoints([from, agent.position.clone()]);
      line.computeLineDistances();
      line.material.opacity = deliverOn * 0.85;
      if (!reducedMotion) line.material.dashOffset = -time * 0.6;
    });

    // verify: the diff plane
    scan.position.y = scanEdge.position.y = scanY;
    scan.material.opacity = scanning * 0.07;
    scanEdge.material.opacity = scanning * 0.8;
    const failNow = slabs[0].userData.fail;
    scan.material.color.copy(ACCENT).lerp(FAIL, failNow);
    scanEdge.material.color.copy(ACCENT).lerp(FAIL, failNow);

    // camera and light
    camera.position.x = mouseEase.x * 0.5;
    camera.position.y = 5.4 + mouseEase.y * 0.35 + outro * 0.6;
    camera.position.z = 10.5 + outro * 1.4;
    camera.lookAt(LOOK);
    pointer.position.set(ledger.position.x + mouseEase.x * 4, 3 + mouseEase.y * 2, 3);

    if (!reducedMotion) {
      const a = dustGeo.attributes.position.array;
      for (let i = 0; i < N; i++) { a[i * 3 + 1] += speed[i] * dt * 0.25; if (a[i * 3 + 1] > 7.5) a[i * 3 + 1] = -1.5; }
      dustGeo.attributes.position.needsUpdate = true;
    }
    grid.position.z = reducedMotion ? 0 : (time * 0.15) % 1;
  }

  function hoverTest() {
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(slabs.map((s) => s.userData.body), false)[0];
    hovered = hit ? slabs.find((s) => s.userData.body === hit.object) ?? null : null;
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    hoverTest();
    update(dt);
    renderer.render(scene, camera);
    raf = reducedMotion || !active ? 0 : requestAnimationFrame(frame);
  }

  function renderOnce() { if (!raf && active) { last = performance.now(); frame(last); } }

  resize();
  window.addEventListener("resize", () => { resize(); renderOnce(); });
  window.addEventListener("pointermove", (e) => { onPointer(e); if (reducedMotion) renderOnce(); }, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else renderOnce();
  });
  renderOnce();

  return {
    /** cx, cy: centre of the free area (0..1 of the canvas); width: its share of the canvas width. */
    setFrame(f) { Object.assign(fit, f); if (reducedMotion) renderOnce(); },
    setStage(p) { state.stage = p; if (reducedMotion) renderOnce(); },
    /** Stop rendering while the canvas is covered (below the story), resume when it shows again. */
    setActive(on) { if (on === active) return; active = on; if (on) renderOnce(); else { cancelAnimationFrame(raf); raf = 0; } },
    dispose() { cancelAnimationFrame(raf); renderer.dispose(); },
  };
}
