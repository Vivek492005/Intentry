// Intentry landing scene: a pencil sketch of the idea, drawn as you scroll.
//   hero / remember: a pencil writes rules into the ledger notebook
//   deliver:         the rules fly to the agent as paper planes; its eyes light up
//   verify:          a magnifier reads the agent's diff, circles a new dependency (FAIL), it is struck out (PASS)
// Plain Canvas 2D, no library. Every line keeps three wobbly variants and the scene swaps between
// them a few times a second ("boiling" lines, as in hand-drawn animation), so it never looks frozen.

const INK = "#2b2721", BLUE = "#2c55b8", RED = "#c23b22", GREEN = "#2f7d4a", BROWN = "#8a6a3b";
const PAPER = "#fbf7ec", PENCIL = "#efdcae";
const MONO = '"Geist Mono", ui-monospace, Consolas, monospace';
const SANS = '"Geist", ui-sans-serif, system-ui, "Segoe UI", sans-serif';
const VARIANTS = 3;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const win = (T, a, b) => clamp((T - a) / (b - a));

let seed = 20261214;
function rnd() { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; }

/* ---------- wobbly geometry ---------- */
function wobbleLine(x1, y1, x2, y2, amt = 1) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const n = Math.max(2, Math.ceil(len / 7));
  const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  const bow = (rnd() - 0.5) * Math.min(len * 0.03, 6) * amt;
  const o1 = (rnd() - 0.3) * 3 * amt, o2 = (rnd() - 0.3) * 3 * amt; // a pencil overshoots a little
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, along = -o1 / len + u * (1 + (o1 + o2) / len), b = Math.sin(Math.PI * u) * bow;
    pts.push([x1 + (x2 - x1) * along + nx * b + (rnd() - 0.5) * 0.9 * amt, y1 + (y2 - y1) * along + ny * b + (rnd() - 0.5) * 0.9 * amt]);
  }
  return pts;
}
function wobbleEllipse(cx, cy, rx, ry, amt = 1, turns = 1.07) {
  const n = Math.max(14, Math.ceil((rx + ry) * 0.6)), a0 = rnd() * Math.PI * 2, k = 1 + (rnd() - 0.5) * 0.06 * amt;
  const pts = [];
  for (let i = 0; i <= n * turns; i++) {
    const a = a0 + (i / n) * Math.PI * 2, r = 1 + (rnd() - 0.5) * 0.035 * amt;
    pts.push([cx + Math.cos(a) * rx * r * k, cy + Math.sin(a) * ry * r]);
  }
  return pts;
}
function bez(p, u) {
  const v = 1 - u;
  return [v * v * v * p[0][0] + 3 * v * v * u * p[1][0] + 3 * v * u * u * p[2][0] + u * u * u * p[3][0],
          v * v * v * p[0][1] + 3 * v * v * u * p[1][1] + 3 * v * u * u * p[2][1] + u * u * u * p[3][1]];
}
function wobbleCurve(p, amt = 1) {
  const pts = [];
  for (let i = 0; i <= 48; i++) { const q = bez(p, i / 48); pts.push([q[0] + (rnd() - 0.5) * 1.6 * amt, q[1] + (rnd() - 0.5) * 1.6 * amt]); }
  return pts;
}
function wobblePoly(points, amt = 1) {
  const pts = [];
  for (let i = 0; i < points.length - 1; i++) { const seg = wobbleLine(...points[i], ...points[i + 1], amt); pts.push(...(i ? seg.slice(1) : seg)); }
  return pts;
}

/* ---------- the drawing: a list of items, each with a time window ---------- */
// T runs -1 → 0 while the page loads (the notebook draws itself), then follows the scroll stage 0 → 4.
const items = [];
function stroke(g, a, b, gen, o = {}) {
  const v = []; for (let i = 0; i < VARIANTS; i++) v.push(gen());
  items.push({ k: "s", g, a, b, v, color: o.color || INK, w: o.w || 1.35, alpha: o.alpha ?? 0.9, dash: !!o.dash, only: o.only, out: o.out });
}
const line = (g, a, b, x1, y1, x2, y2, o = {}) => stroke(g, a, b, () => wobbleLine(x1, y1, x2, y2, o.amt ?? 1), o);
const ellipse = (g, a, b, cx, cy, rx, ry, o = {}) => stroke(g, a, b, () => wobbleEllipse(cx, cy, rx, ry, o.amt ?? 1), o);
function rect(g, a, b, x, y, w, h, o = {}) {
  const d = (b - a) / 4;
  line(g, a, a + d, x, y, x + w, y, o); line(g, a + d, a + 2 * d, x + w, y, x + w, y + h, o);
  line(g, a + 2 * d, a + 3 * d, x + w, y + h, x, y + h, o); line(g, a + 3 * d, b, x, y + h, x, y, o);
}
const fill = (g, a, b, x, y, w, h, color, alpha = 1) => items.push({ k: "f", g, a, b, x, y, w, h, color, alpha });
const text = (g, a, b, x, y, str, font, color = INK, o = {}) =>
  items.push({ k: "t", g, a, b, x, y, str, font, color, align: o.align || "left", pencil: !!o.pencil, out: o.out });
function hatch(g, a, b, x, y, w, h, sp, o = {}) {
  const ls = [];
  for (let c = -h; c < w; c += sp) { const t0 = Math.max(0, -c), t1 = Math.min(h, w - c); if (t1 - t0 > 3) ls.push([x + c + t0, y + h - t0, x + c + t1, y + h - t1]); }
  ls.forEach((L, i) => { const s = a + ((b - a) * i) / ls.length; line(g, s, Math.min(b, s + (b - a) * 0.3), ...L, { amt: 0.5, w: 0.9, alpha: 0.4, ...o }); });
}

/* where each group sits, for a tall frame (P) and a wide one (L) */
const LAYOUTS = {
  P: { w: 620, h: 960, book: [20, 20], agent: [390, 330], diff: [30, 650],
       plane: [[362, 200], [540, 190], [300, 430], [398, 440]], arrow: [[430, 600], [400, 640], [360, 630], [330, 662]] },
  L: { w: 1000, h: 640, book: [20, 150], agent: [580, 30], diff: [560, 330],
       plane: [[362, 300], [450, 110], [520, 190], [588, 140]], arrow: [[805, 150], [880, 190], [900, 260], [880, 322]] },
};

/* --- the ledger notebook (340 x 380) --- */
const RULES = [
  ["constraint", BLUE, "no new dependencies"],
  ["constraint", BLUE, "don't edit migrations/"],
  ["decision", BROWN, "postgres, not sqlite"],
  ["error", RED, "ECONNRESET → backoff"],
  ["constraint", BLUE, "never weaken a test"],
];
hatch("book", -1, -0.6, 10, 12, 340, 380, 9);
fill("book", -1, -0.8, 0, 0, 340, 380, PAPER);
rect("book", -1, -0.72, 0, 0, 340, 380, { w: 1.6 });
for (let i = 0; i < 9; i++) ellipse("book", -0.8 + i * 0.02, -0.68 + i * 0.02, 30 + i * 35, 0, 6, 11, { w: 1.2 });
text("book", -0.74, -0.56, 22, 50, "the ledger", `600 24px ${SANS}`);
text("book", -0.7, -0.56, 318, 50, "append-only", `500 11px ${MONO}`, "rgba(43,39,33,.5)", { align: "right" });
line("book", -0.72, -0.58, 88, 70, 88, 370, { color: RED, alpha: 0.45, w: 1.1 });
for (let i = 0; i < 6; i++) line("book", -0.7 + i * 0.02, -0.55 + i * 0.02, 12, 104 + i * 52, 328, 104 + i * 52, { alpha: 0.22, w: 1, amt: 0.6 });
const ruleWin = [[-0.45, -0.05], [0.15, 0.35], [0.35, 0.55], [0.55, 0.75], [0.75, 0.92]];
RULES.forEach(([tag, col, str], i) => {
  const [a, b] = ruleWin[i], y = 96 + i * 52;
  rect("book", a, a + 0.06, 10, y - 15, 70, 19, { color: col, w: 1.1, amt: 0.7 });
  text("book", a + 0.03, a + 0.07, 45, y - 1, tag.toUpperCase(), `600 9.5px ${MONO}`, col, { align: "center" });
  text("book", a + 0.07, b, 98, y, str, `500 17px ${SANS}`, INK, { pencil: true });
});
rect("book", 0.9, 0.96, 222, 330, 98, 30, { color: BLUE, w: 1.6, amt: 1.3 });
text("book", 0.93, 1.0, 271, 351, "saved ✓", `700 15px ${MONO}`, BLUE, { align: "center" });

/* --- the agent (220 x 270) --- */
line("agent", 1.1, 1.16, 110, 40, 110, 14, { w: 1.5 });
ellipse("agent", 1.14, 1.2, 110, 9, 7, 7, { w: 1.4 });
fill("agent", 1.1, 1.2, 20, 40, 180, 130, PAPER);
rect("agent", 1.1, 1.3, 20, 40, 180, 130, { w: 1.8 });
rect("agent", 1.2, 1.32, 6, 82, 14, 42, { w: 1.3 });
rect("agent", 1.2, 1.32, 200, 82, 14, 42, { w: 1.3 });
rect("agent", 1.24, 1.36, 40, 60, 140, 78, { w: 1.1, alpha: 0.6 });
ellipse("agent", 1.28, 1.38, 80, 98, 13, 13, { w: 1.4 });
ellipse("agent", 1.3, 1.4, 140, 98, 13, 13, { w: 1.4 });
line("agent", 1.34, 1.42, 92, 124, 128, 124, { w: 1.5 });
line("agent", 1.36, 1.44, 80, 170, 70, 200, { w: 1.4 });
line("agent", 1.36, 1.44, 140, 170, 150, 200, { w: 1.4 });
text("agent", 1.38, 1.46, 110, 196, "agent", `600 12px ${MONO}`, "rgba(43,39,33,.65)", { align: "center" });
hatch("agent", 1.3, 1.45, 24, 140, 172, 26, 7, { alpha: 0.3 });
fill("agent", 1.72, 1.82, 10, 215, 200, 54, PAPER, 0.95);
rect("agent", 1.72, 1.84, 10, 215, 200, 54, { color: BLUE, w: 1.3 });
line("agent", 1.72, 1.76, 96, 215, 110, 200, { color: BLUE, w: 1.3 });
line("agent", 1.72, 1.76, 110, 200, 120, 215, { color: BLUE, w: 1.3 });
text("agent", 1.78, 1.9, 22, 238, "3 rules in context", `600 14px ${SANS}`, BLUE);
text("agent", 1.84, 1.96, 22, 258, "deps · postgres · backoff", `500 10.5px ${MONO}`, "rgba(43,39,33,.6)");

/* --- the paper-plane trail and the patch arrow (one per layout) --- */
for (const k of ["P", "L"]) {
  stroke("abs", 1.38, 1.62, () => wobbleCurve(LAYOUTS[k].plane, 0.8), { dash: true, alpha: 0.45, w: 1.2, color: BLUE, only: k });
  stroke("abs", 2.02, 2.16, () => wobbleCurve(LAYOUTS[k].arrow, 0.8), { w: 1.4, only: k });
  const [p2, p3] = [LAYOUTS[k].arrow[2], LAYOUTS[k].arrow[3]];
  const ang = Math.atan2(p3[1] - p2[1], p3[0] - p2[0]);
  for (const s of [-1, 1]) {
    const a = ang + Math.PI + s * 0.45;
    line("abs", 2.14, 2.18, p3[0], p3[1], p3[0] + Math.cos(a) * 14, p3[1] + Math.sin(a) * 14, { w: 1.4, only: k });
  }
}

/* --- the agent's diff (400 x 260) --- */
const CODE = ['  "dependencies": {', '    "zod": "^3.23",', '+   "left-pad": "^1.3"', "  }"];
const LINE_Y = (i) => 78 + i * 30;
hatch("diff", 2.1, 2.34, 10, 12, 400, 260, 9);
fill("diff", 2.1, 2.22, 0, 0, 400, 260, PAPER);
rect("diff", 2.1, 2.3, 0, 0, 400, 260, { w: 1.6 });
text("diff", 2.2, 2.32, 16, 28, "agent's diff · package.json", `500 12px ${MONO}`, "rgba(43,39,33,.6)");
line("diff", 2.22, 2.3, 8, 42, 392, 42, { alpha: 0.35, w: 1 });
CODE.forEach((s, i) => text("diff", 2.3 + i * 0.03, 2.38 + i * 0.03, 18, LINE_Y(i), s, `500 16px ${MONO}`, i === 2 ? GREEN : INK));
line("diff", 2.4, 2.46, 20, 205, 250, 203, { alpha: 0.3, w: 3, amt: 1.4 });
line("diff", 2.42, 2.48, 20, 230, 180, 229, { alpha: 0.3, w: 3, amt: 1.4 });
ellipse("diff", 2.72, 2.8, 150, LINE_Y(2) - 6, 156, 24, { color: RED, w: 2.2, amt: 1.4 });
text("diff", 2.78, 2.84, 384, 190, "FAIL · no-new-deps", `700 14px ${MONO}`, RED, { align: "right", out: [2.9, 2.95] });
line("diff", 2.86, 2.9, 24, LINE_Y(2) - 5, 262, LINE_Y(2) - 8, { w: 2.2 });
line("diff", 2.9, 2.93, 300, LINE_Y(2) - 10, 314, LINE_Y(2) + 4, { color: GREEN, w: 2.6 });
line("diff", 2.92, 2.95, 314, LINE_Y(2) + 4, 344, LINE_Y(2) - 30, { color: GREEN, w: 2.6 });
text("diff", 2.93, 3.0, 384, 190, "PASS · 4 checks", `700 14px ${MONO}`, GREEN, { align: "right" });

/* --- moving props, drawn around their own origin --- */
const many = (gen) => Array.from({ length: VARIANTS }, gen);
const PLANE = many(() => wobblePoly([[16, 0], [-12, -9], [-6, 0], [-12, 9], [16, 0]], 0.5));
const PLANE_FOLD = many(() => wobbleLine(-6, 0, 16, 0, 0.4));
const LENS = many(() => wobbleEllipse(0, 0, 30, 30, 0.8, 1.04));
const HANDLE = many(() => wobbleLine(22, 22, 54, 54, 0.6));
const PEN_OUT = many(() => wobblePoly([[0, 0], [24, -7], [128, -7], [128, 7], [24, 7], [0, 0]], 0.5));
const PEN_BAND = many(() => wobblePoly([[128, -7], [140, -7], [140, 7], [128, 7]], 0.4));
const PEN_ERASER = many(() => wobblePoly([[140, -7], [152, -6], [154, 0], [152, 6], [140, 7]], 0.4));
const PEN_GRAIN = many(() => wobbleLine(30, 0, 124, 0, 0.4));

export function createScene(canvas, { reducedMotion = false } = {}) {
  const ctx = canvas.getContext("2d");
  const fit = { cx: 0.75, cy: 0.5, width: 0.35, height: 0.7 };
  const view = { x: 0, y: 0, s: 1, ready: false };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const pen = { x: 0, y: 0, ready: false };
  const state = { stage: 0, shown: 0 };
  let W = 1, H = 1, dpr = 1, active = true, raf = 0, last = performance.now(), time = 0;
  const t0 = last;

  window.addEventListener("pointermove", (e) => { pointer.x = e.clientX / window.innerWidth - 0.5; pointer.y = e.clientY / window.innerHeight - 0.5; }, { passive: true });

  function resize() {
    W = canvas.clientWidth || window.innerWidth; H = canvas.clientHeight || window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  const layoutKey = () => ((fit.width * W) / (fit.height * H) > 1.05 ? "L" : "P");

  function polyline(pts, ox, oy, f, dash) {
    const n = pts.length - 1, upto = f * n, k = Math.floor(upto);
    ctx.beginPath(); ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
    for (let i = 1; i <= k; i++) {
      if (dash && (i >> 1) % 2) ctx.moveTo(pts[i][0] + ox, pts[i][1] + oy); else ctx.lineTo(pts[i][0] + ox, pts[i][1] + oy);
    }
    if (k < n && !(dash && ((k + 1) >> 1) % 2)) { const r = upto - k, p = pts[k], q = pts[k + 1]; ctx.lineTo(p[0] + (q[0] - p[0]) * r + ox, p[1] + (q[1] - p[1]) * r + oy); }
    ctx.stroke();
  }
  /** a pencil line: the main pass plus a faint second pass from another variant */
  function sketch(v, boil, ox, oy, f, color, w, alpha, dash = false) {
    ctx.strokeStyle = color; ctx.lineWidth = w;
    // boil comes from time, which can be negative or NaN on the first frame: wrap it into 0..VARIANTS-1
    const b = Number.isFinite(boil) ? ((Math.floor(boil) % VARIANTS) + VARIANTS) % VARIANTS : 0;
    ctx.globalAlpha = alpha; polyline(v[b], ox, oy, f, dash);
    ctx.globalAlpha = alpha * 0.3; polyline(v[(b + 1) % VARIANTS], ox + 0.7, oy + 0.5, f, dash);
  }

  function draw() {
    const T = state.shown + (reducedMotion ? 1 : clamp((performance.now() - t0) / 2200)) - 1;
    const s = state.shown, key = layoutKey(), L = LAYOUTS[key];
    const boil = reducedMotion ? 0 : Math.floor(time * 5);
    const lw = (w) => Math.min(w / view.s, w * 2.4);

    // gentle focus: the part the current chapter talks about stays dark, the rest fades back
    const back = win(s, 3.4, 3.9);
    const ga = {
      book: (1 - 0.55 * win(s, 1.4, 2.0)) * (1 - back) + back,
      agent: (1 - 0.45 * win(s, 2.5, 2.9)) * (1 - back) + back,
      diff: 1, abs: 1,
    };
    const depth = { book: 1, agent: 1.8, diff: 1.3, abs: 1.4 };
    const off = (g) => {
      const base = g === "abs" ? [0, 0] : L[g];
      return [base[0] + pointer.sx * 14 * depth[g], base[1] + pointer.sy * 10 * depth[g]];
    };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.x, dpr * view.y);
    ctx.lineCap = "round"; ctx.lineJoin = "round";

    let penTarget = null;
    for (const it of items) {
      if (it.only && it.only !== key) continue;
      const f = win(T, it.a, it.b);
      if (f <= 0) continue;
      let al = ga[it.g];
      if (it.out) al *= 1 - win(T, it.out[0], it.out[1]);
      if (al <= 0.01) continue;
      const [ox, oy] = off(it.g);
      if (it.k === "s") sketch(it.v, boil, ox, oy, ease(f), it.color, lw(it.w), al * it.alpha, it.dash);
      else if (it.k === "f") { ctx.globalAlpha = al * it.alpha * f; ctx.fillStyle = it.color; ctx.fillRect(it.x + ox, it.y + oy, it.w, it.h); }
      else {
        ctx.font = it.font; ctx.fillStyle = it.color; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        const w = ctx.measureText(it.str).width, x0 = it.align === "center" ? -w / 2 : it.align === "right" ? -w : 0;
        ctx.save(); ctx.translate(it.x + ox, it.y + oy);
        ctx.beginPath(); ctx.rect(x0 - 2, -40, (w + 4) * f, 60); ctx.clip();
        ctx.globalAlpha = al; ctx.fillText(it.str, x0, 0); ctx.restore();
        if (it.pencil && f < 1) penTarget = [it.x + ox + x0 + w * f, it.y + oy + 2];
      }
    }

    // the agent's eyes light up once the rules have arrived, follow the pointer, and blink now and then
    const agentOn = win(T, 1.3, 1.4) * ga.agent;
    if (agentOn > 0) {
      const [ox, oy] = off("agent"), glow = win(T, 1.7, 1.9);
      const blink = !reducedMotion && time % 3.4 < 0.14;
      for (const ex of [80, 140]) {
        ctx.globalAlpha = agentOn * 0.2 * glow; ctx.fillStyle = BLUE;
        ctx.beginPath(); ctx.arc(ex + ox, 98 + oy, 17, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = agentOn;
        if (blink) { ctx.strokeStyle = INK; ctx.lineWidth = lw(2); ctx.beginPath(); ctx.moveTo(ex - 7 + ox, 98 + oy); ctx.lineTo(ex + 7 + ox, 98 + oy); ctx.stroke(); }
        else { ctx.fillStyle = glow > 0.5 ? BLUE : INK; ctx.beginPath(); ctx.arc(ex + ox + pointer.sx * 8, 98 + oy + pointer.sy * 8, 5, 0, Math.PI * 2); ctx.fill(); }
      }
    }

    // paper planes carry the rules from the notebook to the agent
    const pv = win(T, 1.45, 1.65) * (1 - win(T, 2.55, 2.75));
    if (pv > 0) {
      const [ox, oy] = off("abs");
      for (let i = 0; i < 3; i++) {
        const u = reducedMotion ? (i + 1) / 4 : (time * 0.26 + i / 3) % 1;
        const p = bez(L.plane, u), q = bez(L.plane, Math.min(1, u + 0.01));
        const a = Math.atan2(q[1] - p[1], q[0] - p[0]), al = pv * Math.pow(Math.sin(Math.PI * u), 0.4);
        ctx.save(); ctx.translate(p[0] + ox, p[1] + oy); ctx.rotate(a); ctx.scale(1.3, 1.3);
        ctx.globalAlpha = al; ctx.fillStyle = PAPER;
        ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-12, -9); ctx.lineTo(-6, 0); ctx.lineTo(-12, 9); ctx.closePath(); ctx.fill();
        sketch(PLANE, boil + i, 0, 0, 1, BLUE, lw(1.2), al);
        sketch(PLANE_FOLD, boil + i, 0, 0, 1, BLUE, lw(0.9), al * 0.6);
        ctx.restore();
      }
    }

    // the magnifier reads the diff line by line and stops on the new dependency
    const mv = win(T, 2.4, 2.5) * (1 - 0.6 * win(T, 2.92, 3.0));
    if (mv > 0) {
      const [ox, oy] = off("diff"), u = win(T, 2.48, 2.72);
      const mx = 70 + u * 120 + Math.sin(u * Math.PI * 2) * 40 * (1 - u), my = LINE_Y(0) - 6 + ease(u) * (LINE_Y(2) - LINE_Y(0));
      ctx.save(); ctx.translate(mx + ox, my + oy);
      ctx.globalAlpha = mv; ctx.fillStyle = "rgba(44,85,184,.12)"; ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
      sketch(LENS, boil, 0, 0, 1, INK, lw(2), mv);
      sketch(HANDLE, boil, 0, 0, 1, INK, lw(4.5), mv);
      ctx.restore();
    }

    // the pencil writes while a rule is being written, and rests by the notebook otherwise
    const bookOn = win(T, -0.7, -0.55) * ga.book;
    if (bookOn > 0) {
      const [ox, oy] = off("book");
      const tgt = penTarget || [ox + 26, oy + 404 + (reducedMotion ? 0 : Math.sin(time * 1.6) * 2)];
      const writing = !!penTarget;
      if (!pen.ready) { pen.x = tgt[0]; pen.y = tgt[1]; pen.ready = true; }
      pen.x += (tgt[0] - pen.x) * 0.25; pen.y += (tgt[1] - pen.y) * 0.25;
      const jig = writing && !reducedMotion ? Math.sin(time * 38) * 1.6 : 0;
      ctx.save(); ctx.translate(pen.x, pen.y + jig); ctx.rotate(writing ? -0.75 : -0.35);
      ctx.globalAlpha = bookOn; ctx.fillStyle = PENCIL;
      ctx.beginPath(); ctx.moveTo(24, -7); ctx.lineTo(128, -7); ctx.lineTo(128, 7); ctx.lineTo(24, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#e8b4a6"; ctx.fillRect(140, -6.5, 12, 13);
      ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(9, -2.6); ctx.lineTo(9, 2.6); ctx.closePath(); ctx.fill();
      sketch(PEN_OUT, boil, 0, 0, 1, INK, lw(1.4), bookOn);
      sketch(PEN_BAND, boil, 0, 0, 1, INK, lw(1.2), bookOn);
      sketch(PEN_ERASER, boil, 0, 0, 1, INK, lw(1.2), bookOn);
      sketch(PEN_GRAIN, boil, 0, 0, 1, INK, lw(0.8), bookOn * 0.5);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /** place the drawing inside the free area the page reported */
  function target() {
    const L = LAYOUTS[layoutKey()], fw = fit.width * W, fh = fit.height * H;
    const s = Math.min(fw / L.w, fh / L.h);
    return { s, x: fit.cx * W - (L.w * s) / 2, y: fit.cy * H - (L.h * s) / 2 };
  }
  function update(dt, snap) {
    state.shown += (state.stage - state.shown) * (snap ? 1 : 1 - Math.pow(0.004, dt));
    const tg = target(), k = snap || !view.ready ? 1 : 1 - Math.pow(0.02, dt);
    view.x += (tg.x - view.x) * k; view.y += (tg.y - view.y) * k; view.s += (tg.s - view.s) * k; view.ready = true;
    const pk = snap ? 1 : 1 - Math.pow(0.05, dt);
    pointer.sx += (pointer.x - pointer.sx) * pk; pointer.sy += (pointer.y - pointer.sy) * pk;
  }

  function frame(now) {
    raf = 0;
    const real = Math.min(0.25, (now - last) / 1000);
    last = now; time += Math.max(0, Math.min(0.05, real)); // a rAF timestamp can be older than performance.now(): never step back
    update(real, false); // layout and stage ease on wall-clock time, so slow machines settle quickly too
    draw();
    if (active && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function renderOnce() { update(0, true); draw(); }
  function start() { if (!raf && active) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !reducedMotion) start(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (reducedMotion) renderOnce(); });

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
    dispose() { cancelAnimationFrame(raf); },
  };
}
