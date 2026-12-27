// shots.js: the 15-second clip for the Intentry Claude Code plugin release.
// Same format as the teaser (../teaser/shots.js, which this file started as a copy of): the ledger mark stays
// locked at the centre while dithered lime-on-ink shots cut on the song's beat. Every command and output line
// shown is real Intentry or Claude Code output, shortened where noted. Every frame is a pure function of t.
(function () {
  "use strict";
  const W = 1920, H = 1080, CX = W / 2, CY = H / 2;
  const C = { ink: "#0e0e10", cream: "#f5f5f2", lime: "#cdf24f", olive: "#2e3a12", red: "#ff4d3d", card: "#16180f" };
  const RAMP = [[14, 14, 16], [46, 58, 18], [205, 242, 79], [245, 245, 242]]; // ink, olive, lime, cream
  const RAMP_CREAM = [[46, 58, 18], [205, 242, 79], [245, 245, 242]];

  // Song beat map. Mixkit "Infected Mushroom Vibes" by Alejandro Magaña (A. M.): 144.652 BPM, beat 0 at 0.2947 s,
  // fitted through the track's strongest hits (rms error 1.3 ms). The film starts at song time 0.
  // Every cut is rounded to a 60 fps frame boundary, so no frame ever shows two shots.
  const B0 = 0.2947, SPB = 60 / 144.652, FPS = 60;
  const q = (t) => Math.round(t * FPS) / FPS;
  const bt = (b) => q(B0 + b * SPB);
  const DUR = q(B0 + 36 * SPB + 0.42);
  const POP = 0.1; // the song's first sound: the mark appears

  const cv = document.getElementById("c");
  const g = cv.getContext("2d");
  const LW = 480, LH = 270, PX = W / LW; // dithered layers are drawn at 1/4 size and shown as 4 px pixels
  const lo = document.createElement("canvas");
  lo.width = LW; lo.height = LH;
  const lg = lo.getContext("2d", { willReadFrequently: true });
  const img = lg.createImageData(LW, LH);
  const LUM = new Float32Array(LW * LH);

  // ---------- helpers ----------
  const { clamp, lerp, inv, ease, hash, spring } = L;
  const fill = (c) => { g.fillStyle = c; g.fillRect(0, 0, W, H); };
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  function txt(s, x, y, font, color, align = "left", ls = "0px", base = "middle") {
    g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.letterSpacing = ls;
    g.fillText(s, x, y); g.letterSpacing = "0px";
  }
  function grid(step, color) {
    g.strokeStyle = color; g.lineWidth = 1; g.beginPath();
    for (let x = CX % step; x < W; x += step) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
    for (let y = CY % step; y < H; y += step) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
    g.stroke();
  }
  function brackets(cx, cy, w, h, len, color, lw = 3) {
    g.strokeStyle = color; g.lineWidth = lw; g.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = cx + (sx * w) / 2, y = cy + (sy * h) / 2;
      g.moveTo(x, y - sy * len); g.lineTo(x, y); g.lineTo(x - sx * len, y);
    }
    g.stroke();
  }
  function dotted(x0, x1, y, gapL, gapR, color) {
    g.fillStyle = color;
    for (let x = x0; x < x1; x += 14) if (x < gapL || x > gapR) g.fillRect(x, y - 1.5, 5, 3);
  }

  // 8x8 Bayer thresholds for ordered dithering.
  const BAYER = (() => {
    let m = [[0]];
    while (m.length < 8) {
      const s = m.length, r = [];
      for (let y = 0; y < 2 * s; y++) { r.push([]); for (let x = 0; x < 2 * s; x++) r[y].push(4 * m[y % s][x % s] + [[0, 2], [3, 1]][(y / s) | 0][(x / s) | 0]); }
      m = r;
    }
    return Float32Array.from(m.flat(), (v) => (v + 0.5) / 64);
  })();

  // Dither a luminance field (LUM, or the grey drawing on the small canvas) onto a colour ramp.
  function flush(ramp, fromCanvas) {
    const d = img.data, n = ramp.length - 1;
    const src = fromCanvas ? lg.getImageData(0, 0, LW, LH).data : null;
    for (let y = 0, i = 0; y < LH; y++) {
      for (let x = 0; x < LW; x++, i++) {
        const l = src ? src[i * 4] / 255 : LUM[i];
        const v = Math.min(n, Math.max(0, l * n));
        let k = v | 0;
        if (v - k > BAYER[(y & 7) * 8 + (x & 7)] && k < n) k++;
        const c = ramp[k];
        d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
      }
    }
    lg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(lo, 0, 0, W, H);
    g.imageSmoothingEnabled = true;
  }

  // Value noise and a three-octave sum, deterministic.
  const h2 = (x, y) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const sm = (k) => k * k * (3 - 2 * k);
  function vn(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), u = sm(x - xi), v = sm(y - yi);
    const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), e = h2(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
  }
  const fbm = (x, y) => 0.55 * vn(x, y) + 0.3 * vn(2.1 * x + 7.3, 2.1 * y + 3.1) + 0.15 * vn(4.3 * x + 1.7, 4.3 * y + 9.2);

  // ---------- the mark ----------
  const MARK = new Path2D("M3 15.5 12 20l9-4.5M3 11.5 12 16l9-4.5M12 3 3 7.5 12 12l9-4.5z");
  const MS = 118; // size of the locked mark, px
  function drawMark(x, y, size, color, tile, s = 1) {
    g.save();
    g.translate(x, y); g.scale(s, s);
    if (tile) {
      const ts = tile.size || size * 1.58;
      g.fillStyle = tile.fill;
      if (tile.circle) { g.beginPath(); g.arc(0, 0, ts / 2, 0, Math.PI * 2); g.fill(); }
      else { rr(-ts / 2, -ts / 2, ts, ts, ts * 0.24); g.fill(); }
    }
    g.scale(size / 24, size / 24); g.translate(-12, -11.5);
    g.strokeStyle = color; g.lineWidth = 1.8; g.lineJoin = "round"; g.lineCap = "round";
    g.stroke(MARK);
    g.restore();
  }
  const MARKS = {
    cream: (s) => drawMark(CX, CY, MS, C.cream, null, s),
    lime: (s) => drawMark(CX, CY, MS, C.lime, null, s),
    inkTile: (s) => drawMark(CX, CY, MS, C.lime, { fill: C.ink }, s),
    limeTile: (s) => drawMark(CX, CY, MS, C.ink, { fill: C.lime }, s),
    limeCircle: (s) => drawMark(CX, CY, MS, C.ink, { fill: C.lime, circle: true, size: 250 }, s),
  };

  // ---------- 3D ----------
  const FOC = 1100, CAMZ = 1500;
  function rot(p, ay, ax) {
    const [x, y, z] = p;
    const cy = Math.cos(ay), sy = Math.sin(ay);
    const X = x * cy + z * sy; let Z = -x * sy + z * cy;
    const cx = Math.cos(ax), sx = Math.sin(ax);
    const Y = y * cx - Z * sx; Z = y * sx + Z * cx;
    return [X, Y, Z];
  }
  const pj = (p, s = 1) => { const z = p[2] + CAMZ; return [(CX + (p[0] * FOC) / z) / s, (CY + (p[1] * FOC) / z) / s, z]; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const LIGHT = norm([-0.35, -0.85, -0.45]); // direction towards the light: up (screen y is down), left, front
  const FACES = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];

  // Faces of a box (centre c, size w h d), spun as part of a group by (ay, ax), as grey polygons.
  function boxFaces(c, w, h, d, ay, ax, out, lines) {
    const V = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) V.push(rot([c[0] + (sx * w) / 2, c[1] + (sy * h) / 2, c[2] + (sz * d) / 2], ay, ax));
    const mid = rot(c, ay, ax);
    FACES.forEach((f, fi) => {
      const P = f.map((i) => V[i]);
      const ctr = P.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4], [0, 0, 0]);
      let n = norm(cross(sub(P[1], P[0]), sub(P[2], P[0])));
      if (dot(n, sub(ctr, mid)) < 0) n = [-n[0], -n[1], -n[2]];
      const view = sub(ctr, [0, 0, -CAMZ]);
      if (dot(n, view) >= 0) return;
      const lum = 0.16 + 0.86 * Math.max(0, dot(n, LIGHT));
      out.push({ z: ctr[2], P, lum, ruled: lines && fi === 2 });
    });
  }
  function drawPolys(polys) {
    polys.sort((a, b) => b.z - a.z);
    for (const p of polys) {
      const Q = p.P.map((v) => pj(v, PX));
      const v = Math.round(255 * clamp(p.lum));
      lg.fillStyle = `rgb(${v},${v},${v})`;
      lg.beginPath(); Q.forEach(([x, y], i) => (i ? lg.lineTo(x, y) : lg.moveTo(x, y))); lg.closePath(); lg.fill();
      if (p.ruled) { // ruled lines on the top face: it is a ledger
        const d = Math.round(v * 0.45);
        lg.strokeStyle = `rgb(${d},${d},${d})`; lg.lineWidth = 1.3;
        for (let i = 1; i <= 5; i++) {
          const a = [lerp(Q[0][0], Q[3][0], i / 6), lerp(Q[0][1], Q[3][1], i / 6)], b = [lerp(Q[1][0], Q[2][0], i / 6), lerp(Q[1][1], Q[2][1], i / 6)];
          lg.beginPath(); lg.moveTo(a[0], a[1]); lg.lineTo(lerp(a[0], b[0], 0.8), lerp(a[1], b[1], 0.8)); lg.stroke();
        }
      }
    }
  }

  // ---------- backgrounds and shots ----------
  // Each shot: (t, u, d) with u = time since the shot started and d = its length.

  function ripple(t, u, o = {}) {
    const bg = o.bg || C.ink, fg = o.fg || C.lime, cx = o.cx ?? CX, cy = o.cy ?? CY, step = o.step || 18, amt = o.amt ?? 1;
    if (!o.noBg) fill(bg);
    g.fillStyle = fg;
    for (let y = step / 2; y < H; y += step) {
      for (let x = step / 2; x < W; x += step) {
        if (o.mask && !o.mask(x, y)) continue;
        const dd = Math.hypot(x - cx, y - cy);
        const w = 0.5 + 0.5 * Math.cos(dd / 64 - t * 7);
        const fall = Math.max(0, 1 - dd / 1250);
        const r = step * 0.5 * w * (0.2 + 0.8 * fall) * amt;
        if (r > 0.7) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
      }
    }
  }

  function wordgrid(t, u) {
    fill(C.ink); grid(90, "rgba(245,245,242,0.08)");
    g.strokeStyle = "rgba(245,245,242,0.22)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, CY - 128); g.lineTo(W, CY - 128); g.moveTo(0, CY + 128); g.lineTo(W, CY + 128); g.stroke();
    const s = ease.outExpo(clamp(u / 0.22));
    txt("INTENTRY", CX - 300 + 300 * s, CY - 300, '900 300px "Big Shoulders"', C.lime, "center", "6px");
    txt("PLUGIN", CX + 300 - 300 * s, CY + 300, '900 300px "Big Shoulders"', C.lime, "center", "6px");
  }

  function radar(t, u) {
    fill(C.ink);
    g.strokeStyle = "rgba(245,245,242,0.2)"; g.lineWidth = 1.5;
    for (let r = 120; r < 1150; r += 120) { g.beginPath(); g.arc(CX, CY, r, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(0, CY); g.lineTo(W, CY); g.moveTo(CX, 0); g.lineTo(CX, H); g.stroke();
    const a = t * 5.5, span = 1.0;
    const cg = g.createConicGradient(a - span, CX, CY), s = span / (Math.PI * 2);
    cg.addColorStop(0, "rgba(205,242,79,0)"); cg.addColorStop(s, "rgba(205,242,79,0.5)"); cg.addColorStop(s + 0.002, "rgba(205,242,79,0)"); cg.addColorStop(1, "rgba(205,242,79,0)");
    g.fillStyle = cg; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 12; i++) { // rules being found: blips light up as the sweep passes
      const ang = hash(i * 3 + 1) * Math.PI * 2, r = 120 * (2 + (i % 7));
      const behind = (((a - ang) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const glow = Math.exp(-behind * 1.6);
      g.fillStyle = `rgba(205,242,79,${0.25 + 0.75 * glow})`;
      const x = CX + Math.cos(ang) * r, y = CY + Math.sin(ang) * r;
      g.fillRect(x - 6, y - 6, 12, 12);
      if (glow > 0.3) { g.strokeStyle = `rgba(205,242,79,${glow})`; g.lineWidth = 2; g.strokeRect(x - 16, y - 16, 32, 32); }
    }
  }

  // Three ledger slabs in 3D, dithered. spread opens the stack; spin turns it.
  function ledger3d(t, u, spread = 0, burst = 0) {
    lg.fillStyle = "#000"; lg.fillRect(0, 0, LW, LH);
    const ay = 0.7 + t * 1.6 + spread * 2.2, ax = 0.42;
    const polys = [];
    for (let i = 0; i < 3; i++) {
      const y = (i - 1) * (190 + spread * 300);
      const sx = (i - 1) * spread * 180;
      boxFaces([sx, y, 0], 1180, 96, 780, ay + (i - 1) * spread * 0.9, ax, polys, true);
    }
    drawPolys(polys);
    if (burst > 0) { // pieces flying off the opened ledger
      for (let i = 0; i < 260; i++) {
        const th = hash(i) * Math.PI * 2, ph = Math.acos(2 * hash(i + 500) - 1), sp = 500 + 1300 * hash(i + 900);
        const r = sp * burst;
        const p = rot([Math.sin(ph) * Math.cos(th) * r, Math.cos(ph) * r * 0.7, Math.sin(ph) * Math.sin(th) * r], t * 0.6, 0.3);
        const [x, y, z] = pj(p, PX);
        if (z < 200) continue;
        const v = Math.round(255 * (0.55 + 0.45 * hash(i + 77)));
        lg.fillStyle = `rgb(${v},${v},${v})`;
        const s = Math.max(1, (3.2 * FOC) / z);
        lg.fillRect(x, y, s, s);
      }
    }
    flush(RAMP, true);
  }
  function ledgerSplit(t, u) {
    ledger3d(t, u, 0);
    g.fillStyle = C.ink; g.fillRect(CX - 92, 0, 184, H); // the mark sits in a dark band through the stack
    g.strokeStyle = "rgba(245,245,242,0.25)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(CX - 92.5, 0); g.lineTo(CX - 92.5, H); g.moveTo(CX + 92.5, 0); g.lineTo(CX + 92.5, H); g.stroke();
  }

  // Cream (or lime) card with dithered edges; left word | mark | right word.
  function edges(t, ramp, strength = 1) {
    for (let y = 0, i = 0; y < LH; y++) {
      for (let x = 0; x < LW; x++, i++) {
        const dx = (x - LW / 2) / (LW / 2), dy = (y - LH / 2) / (LH / 2);
        const r = Math.sqrt(dx * dx * 0.8 + dy * dy * 1.1);
        LUM[i] = clamp(1.55 - r * 0.95 * strength + 0.45 * (fbm(x / 38 + t * 0.6, y / 38) - 0.5));
      }
    }
    flush(ramp);
  }
  function couplet(left, right, bg, size = 112) {
    return (t, u) => {
      if (bg === "cream") edges(t, RAMP_CREAM, 1.05); else { fill(C.lime); ripple(t, u, { noBg: true, fg: "rgba(46,58,18,0.55)", step: 20, amt: 0.55, mask: (x, y) => Math.abs(y - CY) > 250 }); }
      const k = ease.outExpo(clamp(u / 0.16));
      const font = `640 ${size}px "Geist"`;
      txt(left, CX - 150 - 40 * (1 - k), CY + 6, font, C.ink, "right", "-4px");
      txt(right, CX + 150 + 40 * (1 - k), CY + 6, font, C.ink, "left", "-4px");
    };
  }

  // Dithered code lines scrolling past, with focus brackets snapping onto the mark.
  function diffscan(t, u, d) {
    const scroll = t * 260;
    for (let y = 0, i = 0; y < LH; y++) {
      const row = Math.floor((y + scroll) / 7), inRow = ((y + scroll) % 7) < 4.5;
      const len = 40 + 300 * hash(row * 7.1), indent = 20 + 40 * Math.floor(hash(row * 3.3) * 4);
      const hot = hash(row * 1.9) > 0.86 ? 0.95 : 0.5;
      for (let x = 0; x < LW; x++, i++) {
        const on = inRow && x > indent && x < indent + len && (x - indent) % 37 < 31;
        LUM[i] = on ? hot * (0.75 + 0.25 * fbm(x / 9, y / 9 + t)) : 0.05 + 0.1 * fbm(x / 40, y / 40 - t * 0.5);
      }
    }
    flush(RAMP);
    const k = ease.outExpo(clamp(u / (d * 0.7)));
    const w = lerp(760, 230, k), h = lerp(520, 230, k);
    brackets(CX, CY, w, h, 36, C.cream, 3);
  }

  // ---------- the plugin story ----------
  // A command typed above the mark, and its real (shortened) output below it.
  function termShot(cmd, out, b0, bOut) {
    const T = L.typeTimes(cmd, bt(b0) + 0.03, bt(b0) + 0.28), tOut = bt(bOut); // fast: the end card repeats the commands
    const f = (t) => {
      fill(C.ink);
      g.fillStyle = "rgba(205,242,79,0.05)";
      for (let y = 0; y < H; y += 6) g.fillRect(0, y, W, 2);
      const font = '500 54px "Geist Mono"';
      g.font = font;
      const dw = g.measureText("$ ").width, full = g.measureText("$ " + cmd).width;
      const x0 = CX - full / 2, y0 = CY - 250;
      txt("$", x0, y0, font, "rgba(245,245,242,0.45)", "left");
      const n = L.countAt(T, t), s = cmd.slice(0, n);
      txt(s, x0 + dw, y0, font, C.cream, "left");
      g.font = font; const w = g.measureText(s).width;
      if (t < tOut && (Math.floor(t * 8) % 2 === 0 || n < cmd.length)) { g.fillStyle = C.lime; g.fillRect(x0 + dw + w + 8, y0 - 30, 28, 60); }
      if (t >= tOut) {
        const k = ease.outExpo(clamp((t - tOut) / 0.18));
        g.globalAlpha = k;
        txt(out, CX, CY + 250 + 24 * (1 - k), '600 54px "Geist Mono"', C.lime, "center");
        g.globalAlpha = 1;
      }
    };
    return { f, T, tOut };
  }
  const MKT = termShot("claude plugin marketplace add Vivek492005/Intentry", "\u2714 Successfully added marketplace: intentry", 4.75, 5.5);
  const INS = termShot("claude plugin install intentry@intentry", "\u2714 Successfully installed plugin: intentry@intentry", 6, 7);

  // What the plugin brings: three parts wired into the mark.
  const KIT = [["Prompt hook", "rules on each prompt", -1, -0.5], ["MCP server", "9 tools", 1, -0.5], ["/intentry:verify", "checks the diff", 0, 1]];
  const KIT_POP = (i) => q(bt(7.75) + 0.06 * i);
  function kit(t) {
    fill(C.cream);
    g.fillStyle = "rgba(14,14,16,0.09)";
    for (let y = 30; y < H; y += 40) for (let x = 30; x < W; x += 40) g.fillRect(x - 1.5, y - 1.5, 3, 3);
    KIT.forEach(([name, sub, side, row], i) => {
      const p = spring(t, KIT_POP(i), 3.2, 0.62);
      if (p <= 0) return;
      const nx = CX + side * 580, ny = CY + row * 310;
      const path = side ? [[nx - side * 210, ny], [CX + side * 320, ny], [CX + side * 150, CY]] : [[CX, ny - 72], [CX, CY + 150]];
      g.strokeStyle = "rgba(14,14,16,0.3)"; g.lineWidth = 2; g.setLineDash([2, 7]);
      g.beginPath(); path.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
      const lens = path.slice(1).map((pt, k) => Math.hypot(pt[0] - path[k][0], pt[1] - path[k][1]));
      const total = lens.reduce((a, b) => a + b, 0);
      for (let m = 0; m < 3; m++) { // rules travelling out of the mark into each part
        let dd = (((t * 480 + (m * total) / 3 + i * 50) % total) + total) % total;
        let k = 0; while (k < lens.length - 1 && dd > lens[k]) { dd -= lens[k]; k++; }
        const f = clamp(dd / lens[k]);
        const px = lerp(path[k + 1][0], path[k][0], f), py = lerp(path[k + 1][1], path[k][1], f);
        g.fillStyle = C.ink; g.fillRect(px - 5, py - 5, 10, 10);
        g.fillStyle = C.lime; g.fillRect(px - 2.5, py - 2.5, 5, 5);
      }
      g.save(); g.translate(nx, ny); g.scale(p, p);
      g.shadowColor = "rgba(14,14,16,0.12)"; g.shadowBlur = 24; g.shadowOffsetY = 8;
      rr(-210, -70, 420, 140, 24); g.fillStyle = "#ffffff"; g.fill();
      g.shadowColor = "transparent"; g.strokeStyle = "rgba(14,14,16,0.12)"; g.lineWidth = 1.5; g.stroke();
      txt(name, 0, -14, name[0] === "/" ? '540 38px "Geist Mono"' : '600 42px "Geist"', C.ink, "center", "-0.5px");
      txt(sub, 0, 36, '500 27px "Geist"', "rgba(14,14,16,0.55)", "center");
      g.restore();
    });
  }

  // The hook at work: a prompt goes in, the project's rule comes with it (real hook output).
  const PROMPT = "add the zod package with npm install";
  function hookShot(t, u) {
    fill(C.ink);
    const k = ease.outExpo(clamp(u / 0.14));
    g.globalAlpha = k;
    rr(CX - 600, CY - 372 + 20 * (1 - k), 1200, 124, 62); g.fillStyle = "#1c1e16"; g.fill();
    txt("you", CX - 548, CY - 310 + 20 * (1 - k), '600 30px "Geist Mono"', C.lime, "left");
    txt(PROMPT, CX - 460, CY - 308 + 20 * (1 - k), '520 46px "Geist"', C.cream, "left", "-0.5px");
    g.globalAlpha = 1;
    g.fillStyle = "rgba(205,242,79,0.45)"; // the prompt's path through the mark
    for (let y = CY - 236; y < CY - 84; y += 14) g.fillRect(CX - 1.5, y, 3, 6);
    for (let y = CY + 84; y < CY + 168; y += 14) g.fillRect(CX - 1.5, y, 3, 6);
    const a = ease.outExpo(clamp((u - 0.2) / 0.2));
    if (a > 0) {
      g.globalAlpha = a;
      const y0 = CY + 176 + 26 * (1 - a);
      rr(CX - 760, y0, 1520, 214, 26); g.fillStyle = C.card; g.fill();
      g.strokeStyle = C.lime; g.lineWidth = 3; g.stroke();
      txt("UserPromptSubmit \u00b7 intentry", CX + 720, y0 - 30, '500 28px "Geist Mono"', "rgba(205,242,79,0.7)", "right");
      txt("Project context to respect (from Intentry):", CX - 712, y0 + 66, '500 38px "Geist Mono"', "rgba(245,245,242,0.6)", "left");
      txt("- [constraint] Use pnpm, not npm, for installing packages", CX - 712, y0 + 146, '500 40px "Geist Mono"', C.lime, "left");
      g.globalAlpha = 1;
    }
  }

  // ~23 tokens: the plugin's always-on cost, as `claude plugin details` estimates it.
  function stat(t, u) {
    fill(C.lime);
    ripple(t, u, { noBg: true, fg: "rgba(46,58,18,0.55)", step: 20, amt: 0.55, mask: (x, y) => Math.abs(y - CY) > 380 });
    const k = ease.outExpo(clamp(u / 0.16));
    txt("~23", CX - 150 - 40 * (1 - k), CY + 10, '900 240px "Big Shoulders"', C.ink, "right", "4px");
    txt("TOKENS", CX + 150 + 40 * (1 - k), CY + 10, '900 240px "Big Shoulders"', C.ink, "left", "4px");
    txt("always-on cost, as claude plugin details estimates it", CX, CY + 300, '500 34px "Geist Mono"', "rgba(14,14,16,0.75)", "center");
  }

  // /intentry:verify: the skill you run yourself, with the real summary line.
  const VCMD = "/intentry:verify";
  const VTYPE = L.typeTimes(VCMD, bt(16.75) + 0.02, bt(16.75) + 0.19), VOUT = bt(17.25);
  function verifyShot(t) {
    fill(C.ink);
    g.fillStyle = "rgba(205,242,79,0.05)";
    for (let y = 0; y < H; y += 6) g.fillRect(0, y, W, 2);
    const n = L.countAt(VTYPE, t), s = VCMD.slice(0, n);
    txt(s, CX, CY - 260, '540 76px "Geist Mono"', C.cream, "center");
    if (t >= VOUT) {
      const k = ease.outExpo(clamp((t - VOUT) / 0.16));
      g.globalAlpha = k;
      ["PASS", "PASS", "PASS"].forEach((p, i) => {
        const x = CX - 330 + i * 230, y = CY + 200;
        rr(x - 95, y - 34, 190, 68, 34); g.fillStyle = "#1c1e16"; g.fill();
        txt("\u2714 " + p, x, y + 2, '600 34px "Geist Mono"', C.lime, "center");
      });
      txt("3 passed, 0 violated", CX, CY + 320 + 20 * (1 - k), '600 56px "Geist Mono"', C.cream, "center");
      g.globalAlpha = 1;
    }
  }

  function noisefield(t, u) {
    for (let y = 0, i = 0; y < LH; y++) {
      for (let x = 0; x < LW; x++, i++) {
        const n = fbm(x / 70 + t * 0.9, y / 55 - t * 0.25);
        LUM[i] = clamp((n - 0.33) * 2.1);
      }
    }
    flush(RAMP);
    g.strokeStyle = "rgba(14,14,16,0.5)"; g.lineWidth = 2;
    for (let y = 20; y < H; y += 48) for (let x = 20; x < W; x += 48) g.strokeRect(x, y, 28, 28);
  }

  function kinetic(t, u) {
    fill(C.lime);
    const rows = ["EVERY PROMPT  ·  ", "YOUR RULES  ·  ", "EVERY PROMPT  ·  ", "YOUR RULES  ·  "];
    g.font = '900 290px "Big Shoulders"'; g.letterSpacing = "4px"; g.textBaseline = "middle"; g.textAlign = "left";
    rows.forEach((s, k) => {
      const y = CY + (k - 1.5) * 262;
      const sw = g.measureText(s).width;
      const dir = k % 2 ? 1 : -1;
      let x = ((((u * 1100 * dir + k * 331) % sw) + sw) % sw) - sw;
      for (; x < W; x += sw) {
        if (k % 2) { g.strokeStyle = C.ink; g.lineWidth = 3; g.strokeText(s, x, y); }
        else { g.fillStyle = C.ink; g.fillText(s, x, y); }
      }
    });
    g.letterSpacing = "0px";
  }

  function sphere(t, u) {
    lg.fillStyle = "#000"; lg.fillRect(0, 0, LW, LH);
    const R = 520, ay = t * 1.25, ax = 0.38, polys = [];
    for (let la = -3; la <= 3; la++) {
      const lat = la * 0.36, n = Math.max(6, Math.round(18 * Math.cos(lat)));
      for (let lo2 = 0; lo2 < n; lo2++) {
        const lon = (lo2 / n) * Math.PI * 2 + la * 0.2;
        const c = [R * Math.cos(lat) * Math.sin(lon), R * Math.sin(lat), R * Math.cos(lat) * Math.cos(lon)];
        const e1 = [Math.cos(lon), 0, -Math.sin(lon)], e2 = [-Math.sin(lat) * Math.sin(lon), Math.cos(lat), -Math.sin(lat) * Math.cos(lon)];
        const cw = 74, ch = 52;
        const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => rot([c[0] + e1[0] * cw * a + e2[0] * ch * b, c[1] + e1[1] * cw * a + e2[1] * ch * b, c[2] + e1[2] * cw * a + e2[2] * ch * b], ay, ax));
        const nr = rot(norm(c), ay, ax), ctr = rot(c, ay, ax);
        const facing = -dot(nr, norm(sub(ctr, [0, 0, -CAMZ])));
        polys.push({ z: ctr[2], P, lum: facing > 0 ? 0.25 + 0.75 * facing * (0.6 + 0.4 * hash(la * 31 + lo2)) : 0.07 });
      }
    }
    drawPolys(polys);
    flush(RAMP, true);
  }

  function orbit(t, u) {
    fill(C.ink);
    for (let k = 0; k < 5; k++) {
      const rx = 240 + k * 150, ry = rx * 0.32, a = -0.25 + k * 0.06;
      g.save(); g.translate(CX, CY); g.rotate(a);
      g.strokeStyle = "rgba(245,245,242,0.13)"; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.stroke();
      const th = t * (1.3 - k * 0.15) + k * 1.7;
      g.fillStyle = C.lime; g.fillRect(Math.cos(th) * rx - 5, Math.sin(th) * ry - 5, 10, 10);
      g.restore();
    }
  }

  function wave(t, u) {
    fill(C.ink);
    for (let j = 0; j < 26; j++) {
      for (let i = 0; i < 140; i++) {
        const x = -1300 + i * 18.6, z = -620 + j * 34;
        const env = 0.1 + 0.9 * Math.pow(Math.abs(x) / 1300, 1.1);
        const y = 330 * env * Math.sin(x / 240 - t * 3.4 + j * 0.3) * Math.cos(j * 0.2 - t * 1.4);
        const [sx, sy, sz] = pj(rot([x, y, z], 0.18 * Math.sin(t * 0.8), 0.5));
        const s = (4.2 * FOC) / sz;
        g.fillStyle = `rgba(205,242,79,${clamp(0.25 + 0.9 * (1 - j / 26))})`;
        g.fillRect(sx - s / 2, sy - s / 2, s, s);
      }
    }
  }

  function tiles(t, u) {
    fill(C.ink);
    const TW = 250, TH = 168, GX = 26, GY = 24, PH = TH + GY;
    for (let c = -4; c <= 4; c++) {
      const x = CX + c * (TW + GX) - TW / 2;
      const shift = u * 760 * (c % 2 ? 1 : -1) + c * 97;
      const base = Math.floor(shift / PH), off = shift - base * PH;
      for (let r = -4; r <= 4; r++) {
        const y = CY + r * PH + off - TH / 2, id = (r - base) * 17 + c * 5;
        if (y > H || y + TH < 0) continue;
        const bad = hash(id * 1.3 + 4) < 0.07;
        rr(x, y, TW, TH, 16); g.fillStyle = C.card; g.fill();
        g.strokeStyle = bad ? C.red : "rgba(205,242,79,0.22)"; g.lineWidth = 2; g.stroke();
        txt(bad ? "✗" : "✓", x + 34, y + 50, '700 46px "Geist"', bad ? C.red : C.lime, "left");
        const hex = Math.floor(hash(id * 7.7) * 0xfffffff).toString(16).padStart(7, "0");
        txt(hex, x + 34, y + TH - 42, '500 26px "Geist Mono"', "rgba(245,245,242,0.5)", "left");
        g.fillStyle = "rgba(245,245,242,0.14)"; g.fillRect(x + 96, y + 44, 110 * hash(id * 2.2) + 20, 10);
      }
    }
  }

  // "One [chips] ledger." / "Every [chips] agent."
  function chip(x, y, r, bg, draw) {
    g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = bg; g.fill(); g.clip(); draw(); g.restore();
  }
  function one(t, u) {
    fill(C.lime);
    ripple(t, u, { noBg: true, fg: "rgba(46,58,18,0.6)", cx: W - 160, cy: CY, step: 20, amt: 0.8, mask: (x) => x > W - 520 });
    const k = ease.outExpo(clamp(u / 0.2));
    txt("One", 250 - 40 * (1 - k), CY - 230, '640 210px "Geist"', C.ink, "left", "-8px");
    g.font = '640 210px "Geist"'; g.letterSpacing = "-8px"; const w = g.measureText("One").width; g.letterSpacing = "0px";
    const cx0 = 250 + w + 150;
    [[C.ink, () => txt("✓", cx0, CY - 222, '700 70px "Geist"', C.lime, "center")],
      [C.cream, () => { g.fillStyle = C.ink; for (let j = 0; j < 3; j++) g.fillRect(cx0 + 96 - 38, CY - 262 + j * 24, j === 2 ? 50 : 76, 9); }],
      [C.olive, () => drawMark(cx0 + 192, CY - 230, 64, C.lime, null)]].forEach(([bg, d], i) => {
      const s = spring(t, bt(18) + 0.06 * i, 3, 0.6);
      if (s <= 0) return;
      g.save(); g.translate(cx0 + i * 96, CY - 230); g.scale(s, s); g.translate(-(cx0 + i * 96), -(CY - 230));
      g.beginPath(); g.arc(cx0 + i * 96, CY - 230, 76, 0, Math.PI * 2); g.fillStyle = C.lime; g.fill();
      chip(cx0 + i * 96, CY - 230, 70, bg, d); g.restore();
    });
    dotted(120, W - 120, CY, CX - 150, CX + 150, "rgba(14,14,16,0.45)");
    txt("plugin.", W - 250 + 40 * (1 - k), CY + 250, '640 210px "Geist"', C.ink, "right", "-8px");
  }
  function every(t, u) {
    fill(C.ink);
    ripple(t, u, { noBg: true, fg: "rgba(205,242,79,0.22)", cx: W - 160, cy: CY, step: 20, amt: 0.8, mask: (x) => x > W - 520 });
    const k = ease.outExpo(clamp(u / 0.2));
    txt("Every", 250 - 40 * (1 - k), CY - 230, '640 210px "Geist"', C.cream, "left", "-8px");
    const icons = [">_", "{ }", "✦"];
    icons.forEach((s, i) => {
      const sc = spring(t, bt(20) + 0.06 * i, 3, 0.6);
      if (sc <= 0) return;
      const x = 330 + i * 96, y = CY + 250;
      g.save(); g.translate(x, y); g.scale(sc, sc); g.translate(-x, -y);
      g.beginPath(); g.arc(x, y, 76, 0, Math.PI * 2); g.fillStyle = C.ink; g.fill();
      g.beginPath(); g.arc(x, y, 70, 0, Math.PI * 2); g.fillStyle = [C.lime, C.cream, C.olive][i]; g.fill();
      txt(s, x, y + 4, '600 50px "Geist Mono"', [C.ink, C.ink, C.lime][i], "center");
      g.restore();
    });
    dotted(120, W - 120, CY, CX - 150, CX + 150, "rgba(245,245,242,0.35)");
    txt("prompt.", W - 250 + 40 * (1 - k), CY + 250, '640 210px "Geist"', C.cream, "right", "-8px");
  }

  function explode(t, u, d) {
    const k = ease.outQuint(clamp(u / d));
    ledger3d(t, u, k, k);
  }

  // Rapid recap: one shot per 16th note.
  const BURST = [
    [(t, u) => ripple(t, u), "lime"], [radar, "lime"], [noisefield, "inkTile"], [wave, "cream"], [sphere, "cream"],
    [tiles, "limeTile"], [wordgrid, "cream"], [diffscan, "cream"], [kinetic, "inkTile"],
  ];
  const burstAt = (i) => bt(23.75 + i / 4);
  function burst(t) {
    let i = 0; while (i < BURST.length - 1 && t >= burstAt(i + 1)) i++;
    BURST[i][0](t, t - burstAt(i), burstAt(i + 1) - burstAt(i));
    return BURST[i][1];
  }

  const STATE = [["TWO", "COMMANDS."], ["YOUR", "RULES."], ["EVERY", "PROMPT."]];
  const stateAt = [bt(26), bt(26.5), bt(27)];
  function statement(t) {
    fill(C.ink);
    let i = 0; while (i < 2 && t >= stateAt[i + 1]) i++;
    const lu = t - stateAt[i], s = 1 + 0.07 * (1 - ease.outExpo(clamp(lu / 0.16)));
    const col = i === 2 ? C.lime : C.cream;
    g.save(); g.translate(CX, CY); g.scale(s, s); g.translate(-CX, -CY);
    g.font = '900 218px "Big Shoulders"'; g.letterSpacing = "4px";
    const room = CX - 150 - 90, widest = Math.max(g.measureText(STATE[i][0]).width, g.measureText(STATE[i][1]).width);
    g.letterSpacing = "0px";
    const size = Math.floor(218 * Math.min(1, room / widest)); // both words share one size, so the pair stays balanced
    txt(STATE[i][0], CX - 150, CY + 10, `900 ${size}px "Big Shoulders"`, col, "right", "4px");
    txt(STATE[i][1], CX + 150, CY + 10, `900 ${size}px "Big Shoulders"`, col, "left", "4px");
    g.restore();
  }

  // Lime flood out of the mark, then the end card.
  function endcard(t) {
    const f = ease.inOutExpo(clamp((t - bt(28)) / 0.26));
    fill(C.ink);
    const side = lerp(186, 2300, f);
    rr(CX - side / 2, CY - side / 2, side, side, lerp(186 * 0.24, 0, f)); g.fillStyle = C.lime; g.fill();
    if (f >= 1) ripple(t, 0, { noBg: true, fg: "rgba(46,58,18,0.35)", step: 20, amt: 0.7, cx: CX, cy: CY, mask: (x, y) => Math.hypot(x - CX, (y - CY) * 1.7) > 760 });
    const slide = ease.outExpo(clamp((t - bt(30)) / 0.4));
    g.font = '900 250px "Big Shoulders"'; g.letterSpacing = "6px";
    const ww = g.measureText("INTENTRY").width; g.letterSpacing = "0px";
    const gap = 60, ms = 170, total = ms + gap + ww;
    const mx = lerp(CX, CX - total / 2 + ms / 2, slide);
    drawMark(mx, CY - 20, ms, C.ink, null, 1);
    if (slide > 0) {
      const x0 = CX - total / 2 + ms + gap;
      // the word slides out from behind the mark: it is clipped to the right of the mark's edge
      const left = mx + ms / 2 + gap * 0.5, wx = lerp(CX + ms / 2 + gap * 0.5 - ww, x0, slide);
      g.save(); g.beginPath(); g.rect(left, CY - 200, W - left, 400); g.clip();
      txt("INTENTRY", wx, CY - 6, '900 250px "Big Shoulders"', C.ink, "left", "6px");
      g.restore();
    }
    const a = ease.outExpo(clamp((t - bt(31)) / 0.35));
    if (a > 0) {
      g.globalAlpha = a;
      txt("Now a Claude Code plugin.", CX, CY - 250 + 16 * (1 - a), '540 44px "Geist"', "rgba(14,14,16,0.8)", "center", "-0.5px");
      const INSTALL = "claude plugin install intentry@intentry";
      g.font = '500 46px "Geist Mono"'; const nw = g.measureText(INSTALL).width;
      rr(CX - nw / 2 - 40, CY + 186 + 16 * (1 - a), nw + 80, 88, 44); g.fillStyle = C.ink; g.fill();
      txt(INSTALL, CX, CY + 232 + 16 * (1 - a), '500 46px "Geist Mono"', C.lime, "center");
      txt("first: claude plugin marketplace add Vivek492005/Intentry", CX, CY + 340 + 16 * (1 - a), '500 30px "Geist Mono"', "rgba(14,14,16,0.7)", "center");
      g.globalAlpha = 1;
    }
  }

  // ---------- the cut list (song beats) ----------
  const SHOTS = [
    [-99, (t, u) => ripple(t, u), "lime"],
    [0, wordgrid, "cream"],
    [0.75, radar, "lime"],
    [1.5, ledgerSplit, "cream"],
    [2, couplet("Now a", "plugin.", "cream", 124), "inkTile"],
    [3, couplet("for", "Claude Code.", "lime", 112), "inkTile"],
    [4.75, MKT.f, "lime"],
    [6, INS.f, "lime"],
    [7.75, kit, "inkTile"],
    [8.75, hookShot, "cream"],
    [10, couplet("Silent", "by default.", "cream", 112), "inkTile"],
    [11, stat, "inkTile"],
    [12.75, kinetic, "inkTile"],
    [14, sphere, "cream"],
    [15, orbit, "lime"],
    [15.75, wave, "cream"],
    [16.75, verifyShot, "lime"],
    [18, one, "inkTile"],
    [20, every, "limeTile"],
    [22, explode, "cream"],
    [23.75, burst, null],
    [26, statement, "lime"],
    [28, endcard, false],
  ].map(([b, f, m]) => ({ t0: b < -50 ? 0 : bt(b), f, m }));

  function seek(t) {
    let i = 0; while (i < SHOTS.length - 1 && t >= SHOTS[i + 1].t0) i++;
    const s = SHOTS[i], t1 = i < SHOTS.length - 1 ? SHOTS[i + 1].t0 : DUR;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.shadowColor = "transparent";
    const r = s.f(t, t - s.t0, t1 - s.t0);
    const m = s.m === null ? r : s.m;
    if (m) MARKS[m](t < POP ? 0 : spring(t, POP, 2.6, 0.5));
  }

  // ---------- sound cues: [file, film time, gain] (the teaser's effects; mix.mjs places each peak on its cue) ----------
  const cues = [["sfx-click.mp3", POP, 0.35]];
  for (const b of [2, 7.75, 10, 18, 22]) cues.push(["sfx-swoosh.mp3", bt(b), 0.3]);
  for (const T of [MKT.T, INS.T, VTYPE]) T.forEach((t, i) => { if (i % 2 === 0) cues.push(["sfx-type.mp3", t, 0.1 + 0.05 * hash(i + 3)]); });
  for (const t of [MKT.tOut, INS.tOut, VOUT]) cues.push(["sfx-success.mp3", t, 0.32]);
  KIT.forEach((_, i) => cues.push(["sfx-click.mp3", KIT_POP(i), 0.16]));
  cues.push(["sfx-send.mp3", bt(8.75), 0.32], ["sfx-toss.mp3", bt(8.75) + 0.2, 0.28]);
  for (const t of stateAt) cues.push(["sfx-click.mp3", t, 0.3]);
  cues.push(["sfx-fill.mp3", bt(28), 0.5], ["sfx-sparkle.mp3", bt(30), 0.45]);

  window.FILM = { DUR, B0, SPB, cues, cuts: SHOTS.map((s) => s.t0) };
  window.seek = seek;
  window.filmReady = Promise.all([
    document.fonts.load('640 100px "Geist"'), document.fonts.load('500 100px "Geist Mono"'), document.fonts.load('900 100px "Big Shoulders"'),
  ]).then(() => { seek(0); return true; });
})();
