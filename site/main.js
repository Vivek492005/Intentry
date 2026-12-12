// Intentry landing page. No dependencies: a small canvas 3D engine, tilt cards, scroll reveal, terminal demo.
(() => {
  "use strict";
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- 3D intent graph (hero) ---------- */
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  const LABELS = [
    "no new deps", "src/legacy/** is protected", "use Postgres", "keep public API", "tests must pass",
    "never push to main", "Zustand, not Redux", "kabhi mat karna", "no secrets in logs", "pnpm only",
  ];
  const N = 150;
  const nodes = [];
  // Fibonacci sphere: evenly spread points
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const t = Math.PI * (3 - Math.sqrt(5)) * i;
    const jitter = 0.86 + Math.random() * 0.22;
    nodes.push({ x: Math.cos(t) * r * jitter, y: y * jitter, z: Math.sin(t) * r * jitter, label: null, phase: Math.random() * Math.PI * 2 });
  }
  LABELS.forEach((l, k) => { nodes[Math.floor((k + 0.5) * (N / LABELS.length))].label = l; });
  // neighbour edges (computed once)
  const edges = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
    const a = nodes[i], b = nodes[j];
    const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    if (d < 0.32) edges.push([i, j, d]);
  }

  let W = 0, H = 0, DPR = 1, R = 1, cx = 0, cy = 0;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    R = Math.min(W, H) * (W < 700 ? 0.42 : 0.36);
    cx = W < 900 ? W / 2 : W * 0.5; cy = H * 0.5;
  }
  resize();
  window.addEventListener("resize", resize);

  let rotY = 0.6, rotX = -0.25, targetX = -0.25, targetY = 0, t0 = performance.now(), visible = true;
  window.addEventListener("pointermove", (e) => {
    targetY = ((e.clientX / window.innerWidth) - 0.5) * 0.9;
    targetX = -0.25 + ((e.clientY / window.innerHeight) - 0.5) * 0.5;
  }, { passive: true });
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(canvas);

  function project(p, sy, cyy, sx, cxx) {
    // rotate around Y then X
    const x1 = p.x * cyy - p.z * sy, z1 = p.x * sy + p.z * cyy;
    const y2 = p.y * cxx - z1 * sx, z2 = p.y * sx + z1 * cxx;
    const f = 2.6 / (2.6 + z2);
    return { X: cx + x1 * R * f, Y: cy + y2 * R * f, z: z2, f };
  }

  function frame(now) {
    const t = (now - t0) / 1000;
    if (!reduce) rotY += 0.0016;
    rotX += (targetX - rotX) * 0.04;
    const ry = rotY + targetY;
    const sy = Math.sin(ry), cyy = Math.cos(ry), sx = Math.sin(rotX), cxx = Math.cos(rotX);
    const P = nodes.map((n) => project(n, sy, cyy, sx, cxx));
    ctx.clearRect(0, 0, W, H);

    // verification scan: a ring sweeping down the sphere, lighting nodes it passes
    const scanY = reduce ? 0.2 : Math.sin(t * 0.55) * 1.05;

    // edges
    for (const [i, j, d] of edges) {
      const a = P[i], b = P[j];
      const depth = (2 - (a.z + b.z) / 2) / 3;
      let alpha = 0.06 + depth * 0.18 * (1 - d / 0.32);
      const near = Math.abs((nodes[i].y + nodes[j].y) / 2 - scanY) < 0.08;
      ctx.strokeStyle = near ? `rgba(34,211,238,${Math.min(0.9, alpha * 3.2)})` : `rgba(124,140,255,${alpha})`;
      ctx.lineWidth = near ? 1.3 : 0.8;
      ctx.beginPath(); ctx.moveTo(a.X, a.Y); ctx.lineTo(b.X, b.Y); ctx.stroke();
    }

    // scan ring (ellipse at height scanY)
    if (Math.abs(scanY) < 1) {
      const rr = Math.sqrt(1 - scanY * scanY);
      ctx.beginPath();
      for (let k = 0; k <= 64; k++) {
        const a = (k / 64) * Math.PI * 2;
        const q = project({ x: Math.cos(a) * rr, y: scanY, z: Math.sin(a) * rr }, sy, cyy, sx, cxx);
        k ? ctx.lineTo(q.X, q.Y) : ctx.moveTo(q.X, q.Y);
      }
      ctx.strokeStyle = "rgba(34,211,238,0.35)"; ctx.lineWidth = 1.2; ctx.stroke();
    }

    // nodes, back to front
    const order = P.map((p, i) => i).sort((a, b) => P[b].z - P[a].z);
    for (const i of order) {
      const p = P[i], n = nodes[i];
      const depth = (1.3 - p.z) / 2.3;
      const lit = Math.abs(n.y - scanY) < 0.07;
      const pulse = 0.6 + 0.4 * Math.sin(t * 2 + n.phase);
      const size = (n.label ? 3.2 : 1.7) * p.f * (lit ? 1.6 : 1);
      ctx.fillStyle = n.label ? `rgba(34,211,238,${0.5 + depth * 0.5})` : lit ? "rgba(52,211,153,0.95)" : `rgba(167,178,255,${0.25 + depth * 0.6 * pulse})`;
      ctx.beginPath(); ctx.arc(p.X, p.Y, size, 0, Math.PI * 2); ctx.fill();
      const inText = Math.abs(p.X - W / 2) < Math.min(W * 0.36, 400) && Math.abs(p.Y - H * 0.5) < H * 0.3 || p.Y > H * 0.84; // keep labels off the text and the scroll hint
      if (n.label && p.z < 0.1 && W > 560 && !inText) {
        ctx.font = `${Math.round(11.5 * p.f)}px ui-monospace, Consolas, monospace`;
        ctx.fillStyle = `rgba(207,213,240,${Math.min(0.85, 0.2 + depth * 0.7)})`;
        ctx.fillText(n.label, p.X + 8, p.Y - 6);
      }
    }
    if (!reduce && visible) requestAnimationFrame(frame);
    else if (!reduce) setTimeout(() => requestAnimationFrame(frame), 300);
  }
  requestAnimationFrame(frame);

  /* ---------- nav background on scroll ---------- */
  const nav = document.getElementById("nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 20);
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll();

  /* ---------- copy install command ---------- */
  const copyBtn = document.getElementById("copy"), copyLabel = document.getElementById("copy-label");
  copyBtn.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText("npm install -g intentry"); copyLabel.textContent = "Copied"; }
    catch { copyLabel.textContent = "Select"; }
    setTimeout(() => { copyLabel.textContent = "Copy"; }, 1800);
  });

  /* ---------- 3D tilt + glare ---------- */
  if (!reduce && window.matchMedia("(pointer: fine)").matches) {
    document.querySelectorAll(".tilt").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        el.style.setProperty("--ry", `${(px - 0.5) * 10}deg`);
        el.style.setProperty("--rx", `${(0.5 - py) * 8}deg`);
        el.style.setProperty("--mx", `${px * 100}%`);
        el.style.setProperty("--my", `${py * 100}%`);
      });
      el.addEventListener("pointerleave", () => { el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); });
    });
  }

  /* ---------- scroll reveal ---------- */
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en, k) => {
      if (!en.isIntersecting) return;
      en.target.style.transitionDelay = `${Math.min(k, 6) * 70}ms`;
      en.target.classList.add("in");
      io.unobserve(en.target);
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

  /* ---------- terminal demo (real output from the CLI) ---------- */
  const term = document.getElementById("term");
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const SCRIPT = [
    { cmd: 'intentry remember --type constraint "Do not add new dependencies" --with-check' },
    { out: '<span class="c-ok">saved constraint ci_73e08a01</span>\n<span class="c-dim">attached check: no-new-deps (mentions not adding dependencies)</span>' },
    { cmd: "# ...the agent fixes the bug, and quietly adds a package..." , comment: true },
    { cmd: "intentry verify --staged" },
    { out: '<span class="c-bad">FAIL</span>  [no-new-deps] Do not add new dependencies  (ci_73e08a01)\n        package.json: added left-pad\n\n<span class="c-dim">0 passed, 1 violated, 0 errors, 0 skipped</span>\n<span class="c-dim">commit blocked (exit 1)</span>' },
    { cmd: "git restore package.json && intentry verify --staged" },
    { out: '<span class="c-ok">PASS</span>  [no-new-deps] Do not add new dependencies  (ci_73e08a01)\n\n<span class="c-dim">1 passed, 0 violated, 0 errors, 0 skipped</span>' },
  ];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let html = "", started = false;
  const render = (extra = "") => { term.innerHTML = html + extra; };
  async function play() {
    if (reduce) {
      html = SCRIPT.map((s) => s.cmd ? (s.comment ? `<span class="c-dim">${esc(s.cmd)}</span>` : `<span class="c-p">$</span> ${esc(s.cmd)}`) : s.out).join("\n") + "\n";
      render(); return;
    }
    for (;;) {
      html = "";
      for (const step of SCRIPT) {
        if (step.cmd) {
          const prefix = step.comment ? '<span class="c-dim">' : '<span class="c-p">$</span> ';
          const suffix = step.comment ? "</span>" : "";
          let typed = "";
          for (const ch of step.cmd) { typed += ch; render(`${prefix}${esc(typed)}${suffix}<span class="cursor"></span>`); await sleep(step.comment ? 18 : 26); }
          html += `${prefix}${esc(step.cmd)}${suffix}\n`;
          await sleep(step.comment ? 500 : 380);
        } else {
          html += step.out + "\n\n"; render('<span class="cursor"></span>'); await sleep(1400);
        }
      }
      await sleep(4200);
    }
  }
  new IntersectionObserver(([en], obs) => { if (en.isIntersecting && !started) { started = true; obs.disconnect(); play(); } }, { threshold: 0.3 }).observe(term);
})();
