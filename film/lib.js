// lib.js: small pure helpers for the launch film.
// Every value the film draws is a function of time t (seconds). Nothing here keeps state between frames.
(function () {
  const L = {};

  L.clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  L.lerp = (a, b, k) => a + (b - a) * k;
  // Progress of t through [a, b], clamped to 0..1.
  L.inv = (a, b, t) => L.clamp((t - a) / (b - a));

  L.ease = {
    linear: (k) => k,
    in: (k) => k * k * k,
    out: (k) => 1 - Math.pow(1 - k, 3),
    inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
    outQuint: (k) => 1 - Math.pow(1 - k, 5),
    inQuint: (k) => k * k * k * k * k,
    inOutQuint: (k) => (k < 0.5 ? 16 * k * k * k * k * k : 1 - Math.pow(-2 * k + 2, 5) / 2),
    outExpo: (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * k)),
    inOutExpo: (k) =>
      k <= 0 ? 0 : k >= 1 ? 1 : k < 0.5 ? Math.pow(2, 20 * k - 10) / 2 : (2 - Math.pow(2, -20 * k + 10)) / 2,
  };

  // Eased progress of t through [a, b].
  L.prog = (a, b, t, e = L.ease.inOut) => e(L.inv(a, b, t));

  // Closed-form step response of a damped spring, started at t0 (seconds).
  // Returns 0 before t0 and settles to 1; damping < 1 overshoots.
  L.spring = (t, t0, freq = 2.2, damping = 0.55) => {
    const s = t - t0;
    if (s <= 0) return 0;
    const w = 2 * Math.PI * freq;
    const z = damping;
    if (z >= 1) return 1 - (1 + w * s) * Math.exp(-w * s);
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s));
  };

  // Piecewise track: keys [[t, value, ease?], ...]; the ease of a key shapes the segment that ends at it.
  L.track = (keys, t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      const [t1, v1, e] = keys[i];
      if (t <= t1) {
        const [t0, v0] = keys[i - 1];
        return L.lerp(v0, v1, (e || L.ease.inOut)(L.inv(t0, t1, t)));
      }
    }
    return keys[keys.length - 1][1];
  };

  // Camera: keys [{t, z, x, y, r, e}]. Zoom is interpolated in log space so pushes feel even.
  L.camera = (keys, t) => {
    if (t <= keys[0].t) return { ...keys[0] };
    for (let i = 1; i < keys.length; i++) {
      const b = keys[i];
      if (t <= b.t) {
        const a = keys[i - 1];
        const k = (b.e || L.ease.inOut)(L.inv(a.t, b.t, t));
        return {
          z: Math.exp(L.lerp(Math.log(a.z), Math.log(b.z), k)),
          x: L.lerp(a.x, b.x, k),
          y: L.lerp(a.y, b.y, k),
          r: L.lerp(a.r || 0, b.r || 0, k),
        };
      }
    }
    return { ...keys[keys.length - 1] };
  };

  // Blend two camera states (log-space zoom).
  L.mixCam = (a, b, k) => ({
    z: Math.exp(L.lerp(Math.log(a.z), Math.log(b.z), k)),
    x: L.lerp(a.x, b.x, k),
    y: L.lerp(a.y, b.y, k),
    r: L.lerp(a.r || 0, b.r || 0, k),
  });

  // CSS transform that puts world point (x, y) at the frame centre at zoom z, rotated r degrees.
  L.camCss = (c, W = 1920, H = 1080) =>
    `translate(${W / 2}px,${H / 2}px) rotate(${c.r || 0}deg) scale(${c.z}) translate(${-c.x}px,${-c.y}px)`;

  // World point -> screen point under camera c.
  L.toScreen = (c, x, y, W = 1920, H = 1080) => {
    const r = ((c.r || 0) * Math.PI) / 180;
    const dx = (x - c.x) * c.z;
    const dy = (y - c.y) * c.z;
    return { x: W / 2 + dx * Math.cos(r) - dy * Math.sin(r), y: H / 2 + dx * Math.sin(r) + dy * Math.cos(r) };
  };

  // Deterministic pseudo-random in [0, 1) from an integer seed.
  L.hash = (n) => {
    let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  // Typing schedule: returns the time each character of `text` appears, spread over [t0, t1]
  // with a natural rhythm (longer gaps after spaces and punctuation, small jitter).
  L.typeTimes = (text, t0, t1) => {
    const gaps = [];
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      const prev = text[i - 1] || "";
      let g = 0.75 + 0.5 * L.hash(i + 7);
      if (prev === " ") g += 0.35;
      if (prev === "," || prev === "\n") g += 0.9;
      if (c === "\n") g = 0.2;
      gaps.push(g);
    }
    const sum = gaps.reduce((a, b) => a + b, 0);
    const out = [];
    let acc = 0;
    for (let i = 0; i < text.length; i++) {
      acc += gaps[i];
      out.push(t0 + ((t1 - t0) * acc) / sum);
    }
    return out;
  };

  // Count of items whose time is <= t.
  L.countAt = (times, t) => {
    let n = 0;
    while (n < times.length && times[n] <= t) n++;
    return n;
  };

  L.px = (v) => `${v.toFixed(3)}px`;

  window.L = L;
})();
