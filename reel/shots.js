// shots.js: a 15-second vertical (9:16) POV reel for the Intentry Claude Code plugin.
// Meme format: captions in cream boxes at the top, the story in cards below, zoom punches on the song's
// beat grid. Its own calmer song (a lo-fi track); the effects are the launch film's. Every frame is a pure function of t.
(function () {
  "use strict";
  const W = 1080, H = 1920, CX = W / 2;
  const C = { ink: "#0e0e10", cream: "#f5f5f2", lime: "#cdf24f", olive: "#2e3a12", red: "#ff4d3d", card: "#16180f", line: "rgba(245,245,242,0.12)" };
  const RAMP = [[14, 14, 16], [22, 26, 14], [46, 58, 18]]; // ink to olive: a quiet dithered background

  // Song: Mixkit "Lo-Fi 04" by Lily J (item 766), 75.622 BPM. The grid below runs in its eighth notes
  // (151.244 per minute). The groove enters on a downbeat at song beat 11 (9.02 s); grid 0 is song beat 13
  // (10.62 s), so the song starts SONG_START seconds in and the end card (grid 28) lands on a downbeat.
  const B0 = 0.2947, SPB = 60 / 151.244, FPS = 60, SONG_START = 10.62 - 0.2947;
  const q = (t) => Math.round(t * FPS) / FPS;
  const bt = (b) => q(B0 + b * SPB);
  const DUR = q(B0 + 36 * SPB + 0.42);
  const POP = 0.1;
  const HITS = [2, 3, 3.75, 4.75, 6, 7, 7.75, 8.75, 10, 11, 11.75, 12.75, 14, 15, 15.75, 16.75, 18, 20, 22, 26, 27].map(bt);

  const cv = document.getElementById("c");
  const g = cv.getContext("2d");
  const LW = 270, LH = 480, PX = W / LW;
  const lo = document.createElement("canvas");
  lo.width = LW; lo.height = LH;
  const lg = lo.getContext("2d");
  const img = lg.createImageData(LW, LH);

  const { clamp, lerp, ease, hash, spring } = L;
  const fill = (c) => { g.fillStyle = c; g.fillRect(0, 0, W, H); };
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  function txt(s, x, y, font, color, align = "left", ls = "0px", base = "middle") {
    g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.letterSpacing = ls;
    g.fillText(s, x, y); g.letterSpacing = "0px";
  }
  const width = (s, font, ls = "0px") => { g.font = font; g.letterSpacing = ls; const w = g.measureText(s).width; g.letterSpacing = "0px"; return w; };
  const EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

  // ---------- background: slow dithered noise ----------
  const BAYER = (() => {
    let m = [[0]];
    while (m.length < 8) {
      const s = m.length, r = [];
      for (let y = 0; y < 2 * s; y++) { r.push([]); for (let x = 0; x < 2 * s; x++) r[y].push(4 * m[y % s][x % s] + [[0, 2], [3, 1]][(y / s) | 0][(x / s) | 0]); }
      m = r;
    }
    return Float32Array.from(m.flat(), (v) => (v + 0.5) / 64);
  })();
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
  function background(t, tint = 0) {
    const d = img.data, n = RAMP.length - 1;
    for (let y = 0, i = 0; y < LH; y++) {
      for (let x = 0; x < LW; x++, i++) {
        const l = clamp((0.6 * vn(x / 46 + t * 0.35, y / 46 - t * 0.2) + 0.4 * vn(x / 17, y / 17 + t * 0.5) - 0.38) * 1.6);
        const v = l * n; let k = v | 0;
        if (v - k > BAYER[(y & 7) * 8 + (x & 7)] && k < n) k++;
        const c = RAMP[k];
        d[i * 4] = c[0] + tint * 60; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
      }
    }
    lg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = false; g.drawImage(lo, 0, 0, W, H); g.imageSmoothingEnabled = true;
  }

  // ---------- the mark ----------
  const MARK = new Path2D("M3 15.5 12 20l9-4.5M3 11.5 12 16l9-4.5M12 3 3 7.5 12 12l9-4.5z");
  function drawMark(x, y, size, color, tileFill, s = 1) {
    g.save(); g.translate(x, y); g.scale(s, s);
    if (tileFill) { const ts = size * 1.58; g.fillStyle = tileFill; rr(-ts / 2, -ts / 2, ts, ts, ts * 0.24); g.fill(); }
    g.scale(size / 24, size / 24); g.translate(-12, -11.5);
    g.strokeStyle = color; g.lineWidth = 1.8; g.lineJoin = "round"; g.lineCap = "round"; g.stroke(MARK);
    g.restore();
  }

  // ---------- captions: cream boxes, one per line, popping in like native reel captions ----------
  const CAP_FONT = '700 56px "Geist"';
  function caption(lines, y0, times, t) {
    lines.forEach((s, i) => {
      const p = spring(t, times[i], 3.4, 0.6);
      if (p <= 0) return;
      const isEmoji = /\p{Extended_Pictographic}/u.test(s);
      const font = isEmoji ? `700 56px "Geist", ${EMOJI}` : CAP_FONT;
      const w = width(s, font, "-1px") + 44, y = y0 + i * 84;
      g.save(); g.translate(CX, y); g.scale(p, p);
      rr(-w / 2, -38, w, 76, 16); g.fillStyle = C.cream; g.fill();
      txt(s, 0, 3, font, C.ink, "center", "-1px");
      g.restore();
    });
  }

  function card(x, y, w, h, stroke) {
    rr(x, y, w, h, 28); g.fillStyle = C.card; g.fill();
    g.strokeStyle = stroke || C.line; g.lineWidth = stroke ? 3 : 2; g.stroke();
  }
  function header(x, y, w, label) { // a window bar on top of a card
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(x + 34 + k * 26, y + 34, 7, 0, Math.PI * 2); g.fillStyle = "rgba(245,245,242,0.22)"; g.fill(); }
    txt(label, x + w - 30, y + 35, '500 26px "Geist Mono"', "rgba(245,245,242,0.45)", "right");
    g.fillStyle = C.line; g.fillRect(x, y + 66, w, 2);
  }
  function bubble(s, x, y, maxW, who, color, bg, align = "left") {
    const font = '520 40px "Geist"';
    const words = s.split(" "), lines = [];
    let cur = "";
    for (const wd of words) { const tryS = cur ? cur + " " + wd : wd; if (width(tryS, font) > maxW - 60 && cur) { lines.push(cur); cur = wd; } else cur = tryS; }
    lines.push(cur);
    const bw = Math.max(...lines.map((l) => width(l, font))) + 60, bh = 36 + lines.length * 54 + 44;
    const bx = align === "left" ? x : x - bw;
    rr(bx, y, bw, bh, 30); g.fillStyle = bg; g.fill();
    txt(who, bx + 30, y + 38, '600 24px "Geist Mono"', color, "left");
    lines.forEach((l, i) => txt(l, bx + 30, y + 96 + i * 54, font, bg === C.lime ? C.ink : C.cream, "left"));
    return bh;
  }

  // ---------- scene 1: the rule you gave three sessions ago, fading ----------
  function sceneRule(t) {
    background(t);
    caption(["POV: you told your AI agent", "\u201cnever skip a failing test\u201d", "three sessions ago"], 330, [POP, bt(0), bt(1)], t);
    const x = 90, y = 820, w = 900, h = 520;
    card(x, y, w, h); header(x, y, w, "session 1 \u00b7 3 days ago");
    const bh = bubble("never skip a failing test. fix the real bug.", x + w - 40, y + 120, 700, "you", C.ink, C.lime, "right");
    bubble("Understood. I'll keep that in mind.", x + 40, y + 150 + bh, 700, "agent", C.lime, "#24271d");
    // forgetting: the old session dissolves in an ordered-dither pattern
    const fade = clamp((t - bt(2.5)) / (bt(4.6) - bt(2.5)));
    if (fade > 0) {
      g.fillStyle = C.ink;
      for (let yy = y - 4; yy < y + h + 4; yy += 12) for (let xx = x - 4; xx < x + w + 4; xx += 12) {
        if (BAYER[(((yy - y) / 12) & 7) * 8 + (((xx - x) / 12) & 7)] < fade * 1.05) g.fillRect(xx, yy, 12, 12);
      }
    }
  }

  // ---------- scene 2: today the agent skips the test ----------
  const SKIP = '  it.skip("logs in", async () => {';
  const SKIP_T = L.typeTimes(SKIP, bt(4.75) + 0.05, bt(5.75));
  function sceneSkip(t) {
    const hit = bt(6), red = t >= hit ? Math.exp(-(t - hit) / 0.12) : 0;
    background(t, red);
    caption(["your agent, today:"], 330, [bt(4.75)], t);
    let sx = 0, sy = 0;
    if (t >= hit && t < hit + 0.3) { const k = 1 - (t - hit) / 0.3; sx = (hash(Math.floor(t * 60)) - 0.5) * 34 * k; sy = (hash(Math.floor(t * 60) + 9) - 0.5) * 34 * k; }
    g.save(); g.translate(sx, sy);
    const x = 60, y = 640, w = 960, h = 560;
    card(x, y, w, h, t >= hit ? C.red : null); header(x, y, w, "login.test.ts");
    const font = '500 36px "Geist Mono"', lx = x + 40;
    txt('describe("auth", () => {', lx, y + 130, font, "rgba(245,245,242,0.55)");
    const n = L.countAt(SKIP_T, t), s = SKIP.slice(0, n);
    if (t >= hit) { g.fillStyle = "rgba(255,77,61,0.18)"; g.fillRect(x + 4, y + 168, w - 8, 60); }
    txt(s, lx, y + 200, font, t >= hit ? "#ff8f80" : C.cream);
    if (t < hit && (n < SKIP.length || Math.floor(t * 8) % 2 === 0)) { g.fillStyle = C.lime; g.fillRect(lx + width(s, font) + 4, y + 180, 20, 42); }
    txt("    await login(user);", lx, y + 270, font, "rgba(245,245,242,0.35)");
    txt("    expect(session.ready).toBe(true);", lx, y + 340, font, "rgba(245,245,242,0.35)");
    txt("  });", lx, y + 410, font, "rgba(245,245,242,0.35)");
    txt("});", lx, y + 480, font, "rgba(245,245,242,0.35)");
    g.restore();
    if (t >= hit) {
      const p = spring(t, hit, 3, 0.5);
      g.save(); g.translate(CX, 1420); g.scale(p, p);
      txt("\ud83d\udc80", 0, 0, `200px ${EMOJI}`, C.cream, "center");
      g.restore();
      caption(["it forgot."], 1600, [bt(7)], t);
    }
  }

  // ---------- scene 3: Intentry's hook hands the rule back (real hook output format) ----------
  function sceneHook(t) {
    background(t);
    caption(["Intentry for Claude Code:"], 330, [bt(8.75)], t);
    const x = 60, y = 560, w = 960;
    const a = spring(t, bt(8.75) + 0.08, 3.2, 0.62);
    if (a > 0) {
      g.save(); g.translate(CX, y + 160); g.scale(a, a); g.translate(-CX, -(y + 160));
      card(x, y, w, 320, C.lime);
      drawMark(x + 70, y + 64, 40, C.ink, C.lime);
      txt("UserPromptSubmit \u00b7 intentry", x + 124, y + 66, '500 28px "Geist Mono"', "rgba(205,242,79,0.8)", "left");
      txt("Project context to respect", x + 40, y + 160, '500 36px "Geist Mono"', "rgba(245,245,242,0.6)", "left");
      txt("(from Intentry):", x + 40, y + 208, '500 36px "Geist Mono"', "rgba(245,245,242,0.6)", "left");
      txt("- [constraint] Never skip a failing test", x + 40, y + 270, '600 36px "Geist Mono"', C.lime, "left");
      g.restore();
    }
    if (t >= bt(10.75)) {
      const k = ease.outExpo(clamp((t - bt(10.75)) / 0.2));
      g.save(); g.globalAlpha = k; g.translate(0, 30 * (1 - k));
      bubble("Got it: no skipping. I fixed the race in login.test.ts instead.", x, y + 380, 820, "agent", C.lime, "#24271d");
      g.restore();
    }
  }

  // ---------- scene 4: /intentry:verify ----------
  const VCMD = "/intentry:verify";
  const VTYPE = L.typeTimes(VCMD, bt(12.75) + 0.04, bt(12.75) + 0.4);
  const PASS = ["no-loosening", "no-new-deps", "public-api"];
  const PASS_AT = (i) => q(bt(14) + 0.12 * i), SUM = bt(15);
  function sceneVerify(t) {
    background(t);
    caption(["then check the diff:"], 330, [bt(12.75)], t);
    const x = 60, y = 560, w = 960, h = 640;
    card(x, y, w, h); header(x, y, w, "claude code");
    const n = L.countAt(VTYPE, t), s = VCMD.slice(0, n);
    txt("> " + s, x + 40, y + 140, '540 48px "Geist Mono"', C.cream, "left");
    PASS.forEach((id, i) => {
      if (t < PASS_AT(i)) return;
      const k = ease.outExpo(clamp((t - PASS_AT(i)) / 0.14));
      g.globalAlpha = k;
      txt("PASS", x + 40, y + 250 + i * 80, '700 38px "Geist Mono"', C.lime, "left");
      txt(`[${id}]`, x + 180, y + 250 + i * 80, '500 38px "Geist Mono"', "rgba(245,245,242,0.8)", "left");
      g.globalAlpha = 1;
    });
    if (t >= SUM) {
      const p = spring(t, SUM, 3, 0.55);
      g.save(); g.translate(CX, y + 540); g.scale(p, p);
      txt("3 passed, 0 violated", 0, 0, '700 54px "Geist Mono"', C.lime, "center");
      g.restore();
      caption(["\u2705 rule kept"], 1460, [bt(16)], t);
    }
  }

  // ---------- scene 5: install, two commands (real output, shortened) ----------
  const CMDS = [["claude plugin marketplace add", "Vivek492005/Intentry", "\u2714 Successfully added marketplace"], ["claude plugin install", "intentry@intentry", "\u2714 Successfully installed plugin"]];
  const CMD_AT = (i) => bt(18 + 2 * i), OK_AT = (i) => bt(19 + 2 * i);
  function sceneInstall(t) {
    background(t);
    caption(["now a Claude Code plugin.", "two commands:"], 330, [bt(18), bt(18.5)], t);
    CMDS.forEach(([a, b, ok], i) => {
      const p = spring(t, CMD_AT(i), 3.2, 0.62);
      if (p <= 0) return;
      const y = 640 + i * 400;
      g.save(); g.translate(CX, y + 150); g.scale(p, p); g.translate(-CX, -(y + 150));
      card(60, y, 960, 300);
      txt("$ " + a, 100, y + 80, '500 40px "Geist Mono"', C.cream, "left");
      txt("  " + b, 100, y + 140, '500 40px "Geist Mono"', C.cream, "left");
      if (t >= OK_AT(i)) txt(ok, 100, y + 230, '600 36px "Geist Mono"', C.lime, "left");
      g.restore();
    });
    caption(["that's it."], 1520, [bt(22)], t);
  }

  // ---------- scene 6: statements on the beat ----------
  const STATE = ["YOUR RULES.", "EVERY PROMPT."];
  function sceneState(t) {
    fill(C.ink);
    const i = t >= bt(27) ? 1 : 0, lu = t - bt(26 + i);
    const s = 1 + 0.08 * (1 - ease.outExpo(clamp(lu / 0.16)));
    const font = (px) => `900 ${px}px "Big Shoulders"`;
    const px = Math.floor(190 * Math.min(1, (W - 120) / width(STATE[i], font(190), "4px")));
    g.save(); g.translate(CX, H / 2); g.scale(s, s);
    txt(STATE[i], 0, 0, font(px), i ? C.lime : C.cream, "center", "4px");
    g.restore();
  }

  // ---------- scene 7: lime flood and end card ----------
  function sceneEnd(t) {
    const f = ease.inOutExpo(clamp((t - bt(28)) / 0.26));
    fill(C.ink);
    const side = lerp(190, 2400, f);
    rr(CX - side / 2, H / 2 - side / 2, side, side, lerp(46, 0, f)); g.fillStyle = C.lime; g.fill();
    const up = ease.outExpo(clamp((t - bt(30)) / 0.4));
    drawMark(CX, lerp(H / 2, 700, up), lerp(120, 150, up), C.ink, null);
    if (up > 0) {
      g.save(); g.beginPath(); g.rect(0, 790, W, 260); g.clip();
      txt("INTENTRY", CX, lerp(1100, 900, up), '900 200px "Big Shoulders"', C.ink, "center", "6px");
      g.restore();
    }
    const a = ease.outExpo(clamp((t - bt(31)) / 0.35));
    if (a > 0) {
      g.globalAlpha = a;
      const dy = 16 * (1 - a);
      txt("Now a Claude Code plugin.", CX, 1060 + dy, '560 46px "Geist"', "rgba(14,14,16,0.85)", "center", "-0.5px");
      const INSTALL = "claude plugin install intentry@intentry", f2 = '500 32px "Geist Mono"';
      const nw = width(INSTALL, f2);
      rr(CX - nw / 2 - 34, 1150 + dy, nw + 68, 80, 40); g.fillStyle = C.ink; g.fill();
      txt(INSTALL, CX, 1191 + dy, f2, C.lime, "center");
      txt("first: claude plugin marketplace add", CX, 1290 + dy, '500 26px "Geist Mono"', "rgba(14,14,16,0.7)", "center");
      txt("Vivek492005/Intentry", CX, 1330 + dy, '500 26px "Geist Mono"', "rgba(14,14,16,0.7)", "center");
      g.globalAlpha = 1;
    }
  }

  const SCENES = [[0, sceneRule], [bt(4.75), sceneSkip], [bt(8.75), sceneHook], [bt(12.75), sceneVerify], [bt(18), sceneInstall], [bt(26), sceneState], [bt(28), sceneEnd]];

  function seek(t) {
    let i = 0; while (i < SCENES.length - 1 && t >= SCENES[i + 1][0]) i++;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
    // zoom punch: a small scale kick on each strong hit, decaying in about 0.1 s
    let kick = 0;
    for (const h of HITS) if (t >= h && t - h < 0.25 && h < bt(28)) kick = Math.max(kick, Math.exp(-(t - h) / 0.07));
    const s = 1 + 0.035 * kick;
    g.setTransform(s, 0, 0, s, CX * (1 - s), (H / 2) * (1 - s));
    SCENES[i][1](t);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---------- sound cues: [file, film time, gain] ----------
  // Kept soft under the lo-fi song: no glitch or impact on the skip, one light pop instead, and every
  // effect about half the level the teaser uses.
  const cues = [["sfx-click.mp3", POP, 0.16], ["sfx-click.mp3", bt(0), 0.12], ["sfx-click.mp3", bt(1), 0.12]];
  for (const b of [4.75, 8.75, 12.75, 18]) cues.push(["sfx-swoosh.mp3", bt(b), 0.13]);
  for (const T of [SKIP_T, VTYPE]) T.forEach((tt, i) => { if (i % 2 === 0) cues.push(["sfx-type.mp3", tt, 0.05 + 0.03 * hash(i + 3)]); });
  cues.push(["sfx-toss.mp3", bt(6), 0.16]);
  cues.push(["sfx-toss.mp3", bt(8.75) + 0.08, 0.14], ["sfx-send.mp3", bt(10.75), 0.16]);
  PASS.forEach((_, i) => cues.push(["sfx-click.mp3", PASS_AT(i), 0.1]));
  cues.push(["sfx-success.mp3", SUM, 0.18]);
  for (let i = 0; i < 2; i++) cues.push(["sfx-click.mp3", CMD_AT(i), 0.1], ["sfx-success.mp3", OK_AT(i), 0.14]);
  cues.push(["sfx-click.mp3", bt(26), 0.14], ["sfx-click.mp3", bt(27), 0.14]);
  cues.push(["sfx-fill.mp3", bt(28), 0.22], ["sfx-sparkle.mp3", bt(30), 0.2]);

  // The mixer reads song from here too, so picture and sound keep one beat map; -16 LUFS sits a little
  // under the teaser's -14 for a calmer reel.
  const song = { file: "audio/src/766.mp3", start: SONG_START, lufs: -16 };
  window.FILM = { DUR, B0, SPB, cues, song, cuts: SCENES.map((s) => s[0]) };
  window.seek = seek;
  window.filmReady = Promise.all([
    document.fonts.load('640 100px "Geist"'), document.fonts.load('500 100px "Geist Mono"'), document.fonts.load('900 100px "Big Shoulders"'),
  ]).then(() => { seek(0); return true; });
})();
