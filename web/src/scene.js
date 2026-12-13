/**
 * The landing page's 3D "ledger", drawn as a pencil sketch on paper: one slab per recorded rule, stacked.
 * Scroll drives it through the product's three steps:
 *   stage 0  hero      the ledger, slowly turning, following the pointer
 *   stage 1  remember  a new rule drops into the stack
 *   stage 2  deliver   the rules that matter for this task slide out in blue pencil; dashed lines carry them to the agent
 *   stage 3  verify    a diff sheet sweeps through the deck from back to front; the dependency rule fails in red, then passes in green after the fix
 *   stage 4  outro     the stack settles
 * The page calls setStage(p) with a continuous value 0..4; everything eases toward the targets that p implies.
 *
 * The pencil look: faces are shaded by screen-space hatching (more layers of strokes the further a face turns from
 * the light), edges are drawn twice with a little jitter and overshoot, and both "boil" (re-jitter a few times a
 * second) the way hand-drawn animation does. On load the lines draw themselves in, then the shading fills.
 *
 * Layout: the slabs are fanned like a deck of index cards (each one a step higher and further back), so every
 * label stays readable. Placement is measured, not guessed: each frame the visible pieces are projected to the
 * screen and the ledger is moved and scaled until that box fills the free area the page reports (setFrame).
 */
import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, EdgesGeometry, Fog, FrontSide,
  GridHelper, Group, IcosahedronGeometry, Line, LineBasicMaterial, LineDashedMaterial, LineSegments, Mesh,
  MeshBasicMaterial, NoToneMapping, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Raycaster,
  SRGBColorSpace, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderer,
} from "three";

// pencils on paper (keep in step with site/style.css)
const PAPER = "#f3ecdd";
const PAPER_HI = new Color("#fbf7ee");
const GRAPHITE = new Color("#2b2721");
const GRAPHITE_SOFT = new Color("#b8ae9b");
const BLUE = new Color("#2c55b8");
const RED = new Color("#c23b22");
const GREEN = new Color("#2f7d4a");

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

const LOOK = new Vector3(0, 0.5, -1.6);
const CAM_Y = 6.1, CAM_Z = 10.2;
const SLAB_W = 2.9, SLAB_D = 1.5;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

// uniforms every pencil material shares: the clock (for boiling) and the pixel ratio (so strokes stay the same size)
const shared = { uTime: { value: 0 }, uPx: { value: 1 }, uBoil: { value: 1 } };

const HATCH_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vN = normalize(normalMatrix * normal);
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const HATCH_FRAG = /* glsl */ `
  uniform vec3 uPaper, uInk, uTint;
  uniform float uTintAmt, uOpacity, uFlat, uRadial, uPaperAlpha, uSeed, uTime, uPx, uDim, uBoil;
  varying vec3 vN;
  varying vec2 vUv;
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  // one layer of pencil strokes at angle ang, gap px apart: broken into dashes of varied length, weight and wobble
  float strokes(vec2 p, float ang, float gap) {
    vec2 d = vec2(cos(ang), sin(ang));
    vec2 n = vec2(-d.y, d.x);
    float t = dot(p, n) / gap;
    float row = floor(t);
    float along = dot(p, d) / (gap * 8.0) + h21(vec2(row, uSeed)) * 7.0;
    float seg = floor(along);
    float on = step(0.2, h21(vec2(row, seg + uSeed)));
    float wob = (h21(vec2(row, seg)) - 0.5) * 0.3 + sin(along * 6.2831) * 0.05;
    float dist = abs(fract(t) - 0.5 - wob) * gap;
    float w = 0.45 + 0.35 * h21(vec2(seg, row));
    return on * (1.0 - smoothstep(w, w + 0.9, dist)) * (0.55 + 0.45 * h21(vec2(row * 3.1, seg)));
  }
  void main() {
    vec3 L = normalize(vec3(-0.3, 0.8, 0.7));
    float shade = uFlat >= 0.0 ? uFlat : 1.0 - clamp(dot(normalize(vN), L), 0.0, 1.0);
    float tick = floor(uTime * 6.0) * uBoil;
    vec2 p = gl_FragCoord.xy / uPx + vec2(h21(vec2(tick, uSeed)), h21(vec2(uSeed, tick))) * 4.0;
    float ink = strokes(p, 0.785, 5.0) * smoothstep(0.12, 0.3, shade);
    ink = max(ink, strokes(p, -0.785, 5.0) * smoothstep(0.5, 0.66, shade) * 0.9);
    ink = max(ink, strokes(p, 0.18, 3.6) * smoothstep(0.8, 0.92, shade) * 0.8);
    ink *= 1.0 - uDim * 0.65;
    vec3 paper = mix(uPaper, uTint, uTintAmt * 0.16);
    vec3 lead = mix(uInk, uTint, uTintAmt);
    float grain = (h21(floor(p)) - 0.5) * 0.035;
    vec3 col = mix(paper, lead, ink * 0.7) + grain;
    float a = uOpacity * mix(ink * 0.85, 1.0, uPaperAlpha);
    if (uRadial > 0.0) a *= 1.0 - smoothstep(0.25, 1.0, length((vUv - 0.5) * 2.0));
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

/** A pencil-shaded surface. flat >= 0 fixes the shade instead of taking it from the light; paperAlpha 0 leaves only the strokes. */
function hatchMaterial({ tint = BLUE, flat = -1, radial = 0, paperAlpha = 1, side = FrontSide } = {}) {
  return new ShaderMaterial({
    vertexShader: HATCH_VERT,
    fragmentShader: HATCH_FRAG,
    transparent: true,
    side,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, // the sketched edges draw over the faces
    depthWrite: paperAlpha > 0,
    uniforms: {
      uPaper: { value: PAPER_HI.clone() }, uInk: { value: GRAPHITE.clone() }, uTint: { value: tint.clone() },
      uTintAmt: { value: 0 }, uOpacity: { value: 1 }, uFlat: { value: flat }, uRadial: { value: radial },
      uPaperAlpha: { value: paperAlpha }, uSeed: { value: Math.random() * 100 }, uDim: { value: 0 },
      uTime: shared.uTime, uPx: shared.uPx, uBoil: shared.uBoil,
    },
  });
}

/** Edges drawn the way a hand draws them: each one twice, a little off, running past the corners. Three takes, to boil between. */
function sketchEdges(geometry, { passes = 2, jitter = 0.018, overshoot = 0.07, color = GRAPHITE, opacity = 0.9 } = {}) {
  const src = new EdgesGeometry(geometry).attributes.position.array;
  const takes = [0, 1, 2].map(() => {
    const out = [];
    const a = new Vector3(), b = new Vector3(), dir = new Vector3(), off = new Vector3();
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < src.length; i += 6) {
        a.set(src[i], src[i + 1], src[i + 2]);
        b.set(src[i + 3], src[i + 4], src[i + 5]);
        const len = a.distanceTo(b);
        dir.subVectors(b, a).normalize();
        const over = Math.min(overshoot, len * 0.2);
        const j = () => off.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(jitter * 2);
        const a2 = a.clone().addScaledVector(dir, -over * Math.random()).add(j());
        const b2 = b.clone().addScaledVector(dir, over * Math.random()).add(j());
        out.push(a2.x, a2.y, a2.z, b2.x, b2.y, b2.z);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(out), 3));
    return g;
  });
  const lines = new LineSegments(takes[0], new LineBasicMaterial({ color: color.clone(), transparent: true, opacity }));
  lines.userData.takes = takes;
  return lines;
}

function labelTexture(kind, text) {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 112;
  const g = c.getContext("2d");
  const col = kind === "constraint" ? "#2c55b8" : kind === "error" ? "#c23b22" : kind === "task" ? "#2f7d4a" : "#7d7565";
  const tag = kind.toUpperCase();
  g.font = "600 28px 'Geist Mono', ui-monospace, monospace";
  const tw = g.measureText(tag).width + 26;
  // the kind, boxed in coloured pencil (two slightly different passes, like the slab edges)
  g.strokeStyle = col; g.lineWidth = 2.5;
  g.strokeRect(22, 31, tw, 50);
  g.globalAlpha = 0.5; g.strokeRect(20, 33, tw + 3, 47); g.globalAlpha = 1;
  g.fillStyle = col;
  g.fillText(tag, 35, 65);
  // the rule itself, shrunk until it fits the card
  let size = 54;
  g.fillStyle = "#26221c";
  for (;;) { g.font = `500 ${size}px 'Geist', system-ui, sans-serif`; if (g.measureText(text).width <= c.width - tw - 76 || size <= 30) break; size -= 2; }
  g.fillText(text, tw + 50, 73);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function makeSlab([kind, text]) {
  const group = new Group();
  const geo = new BoxGeometry(SLAB_W, 0.11, SLAB_D);
  const fill = hatchMaterial();
  const body = new Mesh(geo, fill);
  const edges = sketchEdges(geo);
  const label = new Mesh(new PlaneGeometry(2.7, 0.295), new MeshBasicMaterial({ map: labelTexture(kind, text), transparent: true, depthWrite: false }));
  label.rotation.x = -Math.PI / 2;
  label.position.set(0, 0.058, SLAB_D / 2 - 0.22); // along the front edge: the part of each card the fan leaves visible
  group.add(body, edges, label);
  group.userData = { body, fill, edges, label, kind, lift: 0, glow: 0, fail: 0, pass: 0, dim: 0, read: 0 };
  return group;
}

export function createScene(canvas, { reducedMotion = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.setClearColor(0x000000, 0); // the page's paper shows through
  renderer.toneMapping = NoToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;
  shared.uPx.value = renderer.getPixelRatio();
  shared.uBoil.value = reducedMotion ? 0 : 1;

  const scene = new Scene();
  scene.fog = new Fog(PAPER, 14, 34);
  const camera = new PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, CAM_Y, CAM_Z);

  // graph paper
  const grid = new GridHelper(60, 60, "#d9cfb9", "#e6dece");
  grid.position.y = -1.6;
  scene.add(grid);

  // graphite dust and eraser crumbs
  const N = 380, pos = new Float32Array(N * 3), speed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 26;
    pos[i * 3 + 1] = Math.random() * 9 - 1.5;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 18;
    speed[i] = 0.05 + Math.random() * 0.15;
  }
  const dustGeo = new BufferGeometry();
  dustGeo.setAttribute("position", new BufferAttribute(pos, 3));
  const dust = new Points(dustGeo, new PointsMaterial({ color: "#6f6757", size: 0.018, transparent: true, opacity: 0.35, depthWrite: false }));
  scene.add(dust);

  // the ledger
  const ledger = new Group();
  scene.add(ledger);
  // a hatched shadow under the stack
  const shadow = new Mesh(new PlaneGeometry(4.4, 1), hatchMaterial({ flat: 0.7, radial: 1, paperAlpha: 0, side: DoubleSide }));
  shadow.material.uniforms.uOpacity.value = 0.55;
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.35, -0.12, 0);
  ledger.add(shadow);

  const slabs = RULES.map((r) => { const s = makeSlab(r); s.userData.relevant = r[2]; ledger.add(s); return s; });
  const incoming = makeSlab(NEW_RULE);
  ledger.add(incoming);

  // the agent the rules are delivered to: a sketched, blue-pencil polyhedron
  const agent = new Group();
  const coreGeo = new IcosahedronGeometry(0.34, 0);
  const core = new Mesh(coreGeo, hatchMaterial());
  core.material.uniforms.uTintAmt.value = 1;
  const coreLines = sketchEdges(coreGeo, { color: BLUE, jitter: 0.012, overshoot: 0.05 });
  const shell = sketchEdges(new IcosahedronGeometry(0.58, 1), { passes: 1, color: BLUE, jitter: 0.015, overshoot: 0.04, opacity: 0.45 });
  agent.add(core, coreLines, shell);
  ledger.add(agent);
  const beams = slabs.filter((s) => s.userData.relevant).map(() => {
    const g = new BufferGeometry().setFromPoints([new Vector3(), new Vector3()]);
    const l = new Line(g, new LineDashedMaterial({ color: BLUE.getHex(), dashSize: 0.1, gapSize: 0.07, transparent: true, opacity: 0 }));
    ledger.add(l);
    return l;
  });

  // the diff that scans the stack: a hatched sheet with a sketched border
  // the diff that reads the deck: an upright hatched sheet with a sketched border, sweeping from back to front
  const scanGeo = new PlaneGeometry(3.5, 1);
  const scan = new Mesh(scanGeo, hatchMaterial({ flat: 0.35, paperAlpha: 0, side: DoubleSide }));
  scan.material.uniforms.uTintAmt.value = 1;
  ledger.add(scan);
  const scanEdge = sketchEdges(scanGeo, { color: BLUE, jitter: 0.02, overshoot: 0.08 });
  ledger.add(scanEdge);

  const boilers = [...slabs, incoming].map((s) => s.userData.edges).concat(coreLines, shell, scanEdge);

  const state = { stage: 0, shown: 0 };
  const mouse = new Vector2(0, 0), mouseEase = new Vector2(0, 0);
  const ray = new Raycaster();
  // where on screen the ledger should sit, as fractions of the canvas (set by the page from its layout)
  const fit = { cx: 0.72, cy: 0.53, width: 0.5, height: 0.74 };
  const fitPos = new Vector3(), box = new Box3(), corner = new Vector3();
  let fitScale = 1, fitted = false;
  let realDt = 0, active = true, hovered = null, raf = 0, last = performance.now(), time = 0, take = -1;
  const tint = new Color();

  function resize() {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  }

  function onPointer(e) {
    mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  }

  /** Draw-in on load: slab i's lines draw from t0, its shading fills after; with reduced motion everything is there at once. */
  function drawIn(i) {
    if (reducedMotion) return [1, 1];
    const t = time * 1.15 - i * 0.11;
    return [clamp(t), ease(clamp((t - 0.55) / 0.6))];
  }

  function update(dt) {
    const p = state.stage;
    const k = reducedMotion ? 1 : 1 - Math.pow(0.0015, dt); // frame-rate independent easing
    state.shown += (p - state.shown) * k;
    const s = state.shown;
    mouseEase.lerp(mouse, reducedMotion ? 1 : 1 - Math.pow(0.02, dt));
    shared.uTime.value = time;

    // boil: swap each sketched outline to another take, six times a second
    const nextTake = reducedMotion ? 0 : Math.floor(time * 6) % 3; // time >= 0, so 0..2
    if (nextTake !== take) { take = nextTake; for (const l of boilers) l.geometry = l.userData.takes[take]; }

    // s = which section is centred in the viewport: 0 hero, 1-3 the three chapters, 4 the terminal band
    const remember = ease(clamp((s - 0.25) / 0.75)), deliver = ease(clamp((s - 1.25) / 0.75));
    const verify = clamp((s - 2.4) / 1.0), outro = ease(clamp((s - 3.5) / 0.5));
    const deliverOn = deliver * (1 - ease(clamp((s - 2.35) / 0.4)));
    // the fan: each card one step up and back, so the front strip (with its label) of every card stays in view
    const spacing = lerp(0.15, 0.1, outro);
    const fan = lerp(lerp(0.48, 0.44, remember), 0.16, outro);
    const n = slabs.length;
    const backZ = -n * fan, midZ = backZ / 2;

    const spin = reducedMotion ? 0 : time * 0.12;
    const settle = Math.max(deliver, clamp(verify * 3));
    ledger.rotation.y = lerp(-0.3 + Math.sin(spin) * 0.17, -0.22, settle * (1 - outro)) + mouseEase.x * 0.22 + outro * Math.sin(spin * 2) * 0.2;
    ledger.rotation.x = 0.03 + mouseEase.y * -0.06;

    const top = n * spacing;
    // verify: the diff sweeps from the back of the deck to the front (0 to 0.45); the dependency rule, the front card,
    // fails (0.4 to 0.8), then passes after the fix
    const scanZ = lerp(backZ - SLAB_D / 2 - 0.4, SLAB_D / 2 + 0.25, ease(clamp(verify / 0.45)));
    const scanning = clamp(Math.min(verify * 8, (0.95 - verify) * 8));

    slabs.forEach((slab, i) => {
      const u = slab.userData;
      const [lineIn, fillIn] = drawIn(i);
      // a slow riffle through the deck while idle
      const wave = reducedMotion ? 0 : Math.max(0, Math.sin(time * 1.1 - i * 0.55)) ** 3 * 0.09 * (1 - settle) * (1 - outro);
      const targetLift = hovered === slab ? 0.16 : 0;
      u.lift += (targetLift - u.lift) * k;
      slab.position.y = i * spacing + wave + u.lift;
      slab.position.x = u.relevant ? deliverOn * 0.8 : 0;
      slab.position.z = -i * fan;
      // the sheet lights each card in blue pencil as it passes over it
      const d = scanZ - (slab.position.z + SLAB_D / 2 - 0.3);
      u.read += (scanning * Math.exp(-(d * d) / 0.12) - u.read) * k;
      const dim = deliverOn * (u.relevant ? 0 : 1);
      const failing = i === 0 && verify >= 0.4 && verify < 0.8 ? 1 : 0;
      const passed = i === 0 && verify >= 0.8 && s < 3.9 ? 1 : 0;
      u.fail += (failing - u.fail) * k;
      u.pass += (passed - u.pass) * k;
      u.glow += ((u.relevant ? deliverOn : 0) - u.glow) * k;
      u.dim += (dim - u.dim) * k;

      // blue pencil for the rules being delivered, red for the failing one, green once it passes
      tint.copy(BLUE).lerp(GREEN, clamp(u.pass)).lerp(RED, clamp(u.fail));
      const tintAmt = clamp(u.glow + u.fail + u.pass + u.read * 0.8);
      const f = u.fill.uniforms;
      f.uTint.value.copy(tint);
      f.uTintAmt.value = tintAmt;
      f.uDim.value = u.dim;
      f.uOpacity.value = fillIn * (1 - u.dim * 0.3);
      const edge = u.edges.material;
      edge.color.copy(GRAPHITE).lerp(GRAPHITE_SOFT, u.dim * 0.8).lerp(tint, tintAmt);
      edge.opacity = hovered === slab ? 1 : 0.9;
      const g = u.edges.geometry;
      g.setDrawRange(0, Math.floor(g.attributes.position.count * lineIn / 2) * 2);
      u.label.material.opacity = fillIn * (1 - u.dim * 0.7);
    });

    // remember: the new rule drops onto the stack, outlined in blue as it lands
    const iu = incoming.userData;
    const landY = n * spacing;
    incoming.position.y = lerp(landY + 3.2, landY, remember);
    incoming.position.z = backZ;
    incoming.rotation.y = (1 - remember) * 0.9;
    const flash = remember * (1 - deliver);
    const shown = clamp(remember * 1.6);
    iu.dim += (deliverOn - iu.dim) * k;
    iu.fill.uniforms.uTintAmt.value = flash * 0.8;
    iu.fill.uniforms.uDim.value = iu.dim;
    iu.fill.uniforms.uOpacity.value = shown * (1 - iu.dim * 0.3);
    iu.edges.material.color.copy(GRAPHITE).lerp(BLUE, flash).lerp(GRAPHITE_SOFT, iu.dim * 0.8);
    iu.edges.material.opacity = shown;
    iu.label.material.opacity = shown * (1 - iu.dim * 0.7);
    incoming.visible = shown > 0.01;

    shadow.material.uniforms.uOpacity.value = 0.5 * drawIn(4)[1];
    shadow.scale.y = SLAB_D + n * fan + 0.9;
    shadow.position.z = midZ;

    // deliver: dashed blue-pencil lines from the relevant rules to the agent
    agent.position.set(lerp(3.7, 3.05, deliver), top * 0.5 + 0.45, midZ * 0.55);
    agent.rotation.y += reducedMotion ? 0 : dt * 0.5;
    agent.rotation.x += reducedMotion ? 0 : dt * 0.2;
    core.material.uniforms.uOpacity.value = deliverOn;
    coreLines.material.opacity = deliverOn;
    shell.material.opacity = deliverOn * 0.45;
    agent.scale.setScalar(0.6 + deliverOn * 0.4);
    agent.visible = deliverOn > 0.01;
    let b = 0;
    slabs.forEach((slab) => {
      if (!slab.userData.relevant) return;
      const line = beams[b++];
      const from = new Vector3(slab.position.x + SLAB_W / 2, slab.position.y, slab.position.z + SLAB_D / 2 - 0.3);
      line.geometry.setFromPoints([from, agent.position.clone()]);
      line.computeLineDistances();
      line.material.opacity = deliverOn * 0.9;
      if (!reducedMotion) line.material.dashOffset = -time * 0.5;
    });

    // verify: the diff sheet, blue while it reads, red where it finds the violation
    const failNow = slabs[0].userData.fail;
    scan.position.set(0.15, top / 2 + 0.1, scanZ);
    scanEdge.position.copy(scan.position);
    scan.scale.y = scanEdge.scale.y = top + 1.1;
    scan.material.uniforms.uOpacity.value = scanning * 0.38;
    scan.material.uniforms.uTint.value.copy(BLUE).lerp(RED, failNow);
    scanEdge.material.opacity = scanning * 0.9;
    scanEdge.material.color.copy(BLUE).lerp(RED, failNow);
    scan.visible = scanEdge.visible = scanning > 0.01;

    camera.position.x = mouseEase.x * 0.5;
    camera.position.y = CAM_Y + mouseEase.y * 0.35 + outro * 0.6;
    camera.position.z = CAM_Z + outro * 1.4;
    camera.lookAt(LOOK);
    fitToFrame(realDt, deliverOn > 0.05);

    if (!reducedMotion) {
      const a = dustGeo.attributes.position.array;
      for (let i = 0; i < N; i++) { a[i * 3 + 1] += speed[i] * dt * 0.2; if (a[i * 3 + 1] > 7.5) a[i * 3 + 1] = -1.5; }
      dustGeo.attributes.position.needsUpdate = true;
    }
    grid.position.z = reducedMotion ? 0 : (time * 0.12) % 1;
  }

  /** Screen box (NDC) of what is visible now: every card, the incoming one once it shows, the agent while it is out. */
  function measure(withAgent) {
    camera.updateMatrixWorld();
    ledger.updateMatrixWorld(true);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const parts = slabs.map((s) => s.userData.body);
    if (incoming.visible) parts.push(incoming.userData.body);
    if (withAgent) parts.push(shell);
    for (const o of parts) {
      box.setFromObject(o);
      for (let c = 0; c < 8; c++) {
        corner.set(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z).project(camera);
        x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y);
      }
    }
    return { x0, x1, y0, y1 };
  }

  /**
   * Move and scale the ledger until its measured screen box fills the free area, centred in it. A feedback loop:
   * one damped correction per frame (so it glides as the deck fans, closes, or the window resizes); on the first
   * frame and with reduced motion, several undamped steps so it starts in place.
   */
  function fitToFrame(dt, withAgent) {
    const steps = reducedMotion || !fitted ? 8 : 1;
    const gain = reducedMotion || !fitted ? 1 : 1 - Math.pow(0.008, dt);
    const L = (fit.cx - fit.width / 2) * 2 - 1, R = (fit.cx + fit.width / 2) * 2 - 1;
    const T = 1 - (fit.cy - fit.height / 2) * 2, B = 1 - (fit.cy + fit.height / 2) * 2;
    for (let i = 0; i < steps; i++) {
      const m = measure(withAgent);
      const bw = Math.max(1e-3, m.x1 - m.x0), bh = Math.max(1e-3, m.y1 - m.y0);
      const target = clamp(fitScale * Math.min((R - L) / bw, (T - B) / bh), 0.3, 2);
      const dist = camera.position.distanceTo(ledger.position);
      const visH = 2 * dist * Math.tan((camera.fov * Math.PI) / 360), visW = visH * camera.aspect;
      fitPos.x += (((L + R) / 2 - (m.x0 + m.x1) / 2) / 2) * visW * gain;
      fitPos.y += (((T + B) / 2 - (m.y0 + m.y1) / 2) / 2) * visH * gain;
      fitScale += (target - fitScale) * gain;
      ledger.position.copy(fitPos);
      ledger.scale.setScalar(fitScale);
    }
    fitted = true;
  }

  function hoverTest() {
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(slabs.map((s) => s.userData.body), false)[0];
    hovered = hit ? slabs.find((s) => s.userData.body === hit.object) ?? null : null;
  }

  function frame(now) {
    // a rAF timestamp can predate the performance.now() taken just before it: never let time run backwards
    const dt = clamp((now - last) / 1000, 0, 0.05);
    realDt = clamp((now - last) / 1000, 0, 0.5); // the fit follows wall-clock time, so slow frames never leave the scene off-frame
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
    /** cx, cy: centre of the free area (0..1 of the canvas); width, height: its share of the canvas. */
    setFrame(f) { Object.assign(fit, f); if (reducedMotion) renderOnce(); },
    setStage(p) { state.stage = p; if (reducedMotion) renderOnce(); },
    /** Stop rendering while the canvas is covered (below the story), resume when it shows again. */
    setActive(on) { if (on === active) return; active = on; if (on) renderOnce(); else { cancelAnimationFrame(raf); raf = 0; } },
    dispose() { cancelAnimationFrame(raf); renderer.dispose(); },
  };
}
