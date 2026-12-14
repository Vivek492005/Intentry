// Opening intro (~3.8 s, once per browser session), drawn like a pencil-test cartoon:
//   write   the word "intentry" is written onto the ink wall, then underlined in highlighter
//   drop    a pencil falls into the strip of paper left of the wall and lands (squash, then stretch, dust)
//   look    it eyes the wall, blinks, and leans back to wind up (anticipation)
//   strain  it leans in and pushes; the wall barely gives and shudders
//   push    one big shove: the wall picks up speed and flies off, trailing speed lines
//   skid    the pencil can't keep up, braces and skids to a stop mid-page (follow-through)
//   done    it grins, crouches, and hops up out of frame as the headline rises
// The head script adds html.intro (and paints a plain ink wall) only when the intro should play: not with
// prefers-reduced-motion, not twice in one session (add ?intro to the URL to see it again). Any click, key,
// wheel or touch skips it. If this module never runs, the head script drops the wall after 6 s on its own.

const INK = "#1f1c17", PAPER = "#fbf7ee", ERASER = "#e3a397";

// The pencil. Pose is driven from JS: .rig (squash and stretch about the feet), .body and .arms (lean about the hip),
// .eyes (look and blink), .grit/.smile (expression). Its hands sit on the drawing's right edge (x≈116).
const PENCIL = `
<svg class="pencil" viewBox="0 0 120 160" aria-hidden="true">
  <defs>
    ${[1, 2, 3].map((s) => `<filter id="sk${s}" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="${s * 7}"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>`).join("")}
    <pattern id="hatch" width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><line x1="0" y1="0" x2="0" y2="4.5" stroke="${INK}" stroke-width="1.1" opacity=".55"/></pattern>
  </defs>
  <g class="sketch" filter="url(#sk1)" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <ellipse class="shadow" cx="48" cy="156" rx="30" ry="3.2" fill="url(#hatch)" stroke="none" opacity=".8"/>
    <g class="puffs"><circle class="puff p1" cx="34" cy="152" r="4"/><circle class="puff p2" cx="26" cy="150" r="3"/><circle class="puff p3" cx="40" cy="154" r="2.5"/><circle class="puff p4" cx="66" cy="153" r="3"/></g>
    <g class="rig">
      <g class="arms arm-far"><path d="M78 80 Q96 86 114 84" opacity=".55"/><circle cx="115" cy="84" r="3.4" fill="${PAPER}" opacity=".7"/></g>
      <g transform="translate(52 104)"><g class="leg leg-a"><path d="M0 0 L5 24 L0 48"/><path d="M-2 49 Q6 46 12 50 Q6 54 -3 52 Z" fill="${INK}"/></g></g>
      <g transform="translate(52 104)"><g class="leg leg-b"><path d="M0 0 L5 24 L0 48"/><path d="M-2 49 Q6 46 12 50 Q6 54 -3 52 Z" fill="${INK}"/></g></g>
      <g class="body">
        <path d="M44 104 L52 122 L60 104" fill="${PAPER}"/>
        <path d="M49.5 116 L52 122 L54.5 116 Z" fill="${INK}"/>
        <rect x="35" y="30" width="34" height="74" rx="2" fill="${PAPER}"/>
        <rect x="57" y="30" width="12" height="74" fill="url(#hatch)" stroke="none"/>
        <path d="M46 31 V103 M57 31 V103" stroke-width="1.3" opacity=".6"/>
        <rect x="34" y="21" width="36" height="10" rx="1.5" fill="${PAPER}"/>
        <path d="M38 22 V30 M42 22 V30 M46 22 V30" stroke-width="1.1" opacity=".7"/>
        <path d="M36 21 Q36 6 52 6 Q68 6 68 21 Z" fill="${ERASER}"/>
        <g class="face">
          <g class="brows"><path d="M58 44 L66 46" stroke-width="2.2"/><path d="M47 45 L54 44" stroke-width="2.2"/></g>
          <g class="eyes"><ellipse class="eye" cx="62" cy="51" rx="2" ry="2.6" fill="${INK}" stroke="none"/><ellipse class="eye" cx="51" cy="51" rx="2" ry="2.6" fill="${INK}" stroke="none"/></g>
          <g class="grit"><rect x="52" y="59" width="12" height="6" rx="2" fill="${PAPER}" stroke-width="1.8"/><path d="M55 59 V65 M58 59 V65 M61 59 V65" stroke-width="1"/></g>
          <path class="smile" d="M51 59 Q58 66 65 59" stroke-width="2"/>
        </g>
      </g>
      <g class="arms arm-near"><path d="M82 74 Q98 72 114 70"/><circle cx="115" cy="70" r="3.6" fill="${PAPER}"/></g>
      <g class="effort"><path d="M70 6 q4 -4 8 0"/><path d="M80 12 q5 -3 8 2"/><path d="M90 24 q2 3 0 6 q-3 -2 0 -6" fill="${PAPER}" stroke-width="1.6"/></g>
    </g>
  </g>
</svg>`;

const UNDERLINE = `<svg class="intro-underline" viewBox="0 0 400 30" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M6 20 C 90 8, 200 26, 300 14 S 380 10, 394 16"/></svg>`;
const SPEED = `<div class="intro-speed" aria-hidden="true">${[18, 31, 44, 57, 70, 83].map((y, i) => `<i style="top:${y}%;width:${120 + ((i * 53) % 170)}px"></i>`).join("")}</div>`;

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (t, a, b) => clamp((t - a) / (b - a)); // 0..1 progress of t through [a, b]

// the timeline, in seconds
const T = { write: [0.1, 0.85], under: [0.75, 1.05], drop: [0.15, 0.6], look: 0.6, wind: [0.95, 1.2], strain: [1.2, 2.0], push: [2.1, 2.95], exit: [3.3, 3.75] };

/** Plays the intro if the head script asked for it. Resolves once the page is uncovered (at once if there is no intro). */
export function playIntro() {
  const root = document.documentElement;
  if (!root.classList.contains("intro")) return Promise.resolve();
  try { sessionStorage.setItem("intentry-intro", "1"); } catch { /* private mode: it just plays again */ }

  const el = document.createElement("div");
  el.id = "intro";
  el.innerHTML = `<div class="intro-wall" aria-hidden="true">${SPEED}<span class="intro-word">intentry${UNDERLINE}</span></div><div class="intro-char" aria-hidden="true">${PENCIL}</div><button class="intro-skip" type="button">Skip intro</button>`;
  document.body.append(el);
  root.classList.remove("intro"); // the real wall now covers the page; drop the placeholder

  const $ = (s) => el.querySelector(s);
  const wall = $(".intro-wall"), word = $(".intro-word"), under = $(".intro-underline path"), speed = $(".intro-speed");
  const char = $(".intro-char"), sketch = $(".sketch"), rig = $(".rig"), body = $(".body"), eyes = $(".eyes");
  const arms = [...el.querySelectorAll(".arms")];

  return new Promise((resolve) => {
    let done = false, raf = 0, boil = 0, prev = performance.now(), prevWall = 0;
    let charX = NaN, charV = 0, released = false, lean = 0;
    const t0 = performance.now();
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf); clearInterval(boil);
      for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.removeEventListener(ev, finish);
      el.classList.add("gone");
      setTimeout(() => el.remove(), 450);
      resolve();
    };
    for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(ev, finish, { passive: true });
    setTimeout(finish, 5400); // hard stop, even if frames are throttled

    // the lines "boil" like hand-drawn animation: a new wobble six times a second
    let take = 1;
    boil = setInterval(() => { take = (take % 3) + 1; sketch.setAttribute("filter", `url(#sk${take})`); }, 160);

    const frame = (now) => {
      const t = (now - t0) / 1000;
      const dt = clamp((now - prev) / 1000, 0.001, 0.05), dtReal = clamp((now - prev) / 1000, 0.001, 0.3);
      prev = now;
      const W = window.innerWidth, H = window.innerHeight, cw = char.offsetWidth;
      const gap0 = Math.max(0.14 * W, cw * 1.35); // the strip of paper the pencil lands in
      const letGo = W * 0.3;                     // past here the wall outruns the pencil

      // ---- the word is written, then underlined
      word.style.clipPath = `inset(-20% ${(1 - easeOut(seg(t, ...T.write))) * 100}% -40% 0)`;
      under.style.strokeDashoffset = String(1 - easeOut(seg(t, ...T.under)));

      // ---- the wall
      let wallX = gap0, phase = "look";
      if (t < T.drop[1]) phase = "drop";
      if (t >= T.strain[0] && t < T.push[0]) {
        phase = "strain";
        const u = seg(t, ...T.strain);
        wallX = gap0 + easeOut(u) * W * 0.05 + Math.sin(t * 72) * 2.4 * (1 - u * 0.4);
      } else if (t >= T.push[0]) {
        const u = seg(t, ...T.push);
        wallX = gap0 + W * 0.05 + Math.pow(u, 2.2) * (W - gap0 + 120); // picks up speed, never eases back in
        phase = released ? "skid" : "push";
        if (t >= T.push[1]) phase = "done";
      }
      // a landing thump shakes the wall a little
      const thump = Math.exp(-((t - T.drop[1]) ** 2) / 0.004) * 3;
      wallX += t < T.strain[0] ? thump * Math.sin(t * 90) : 0;
      wall.style.transform = `translate3d(${wallX}px,0,0)`;
      const v = (wallX - prevWall) / dt; prevWall = wallX;
      speed.style.opacity = String(clamp((v - 400) / 2600));

      // ---- the pencil: it rides the wall's edge while pushing, then skids to a stop
      const reach = wallX - cw + 4;
      // glued to the wall's edge until it outruns the pencil; it lets go at the edge (even after a long dropped frame),
      // keeping the wall's speed, then friction slows it (real elapsed time, so a stalled tab cannot freeze the skid)
      if (!released) {
        const wasX = charX;
        charX = reach;
        if (!Number.isNaN(wasX)) charV = Math.min((reach - wasX) / dt, 2400);
        if (phase === "push" && reach > letGo) released = true;
      } else {
        const real = dtReal;
        charX += charV * real; charV *= Math.exp(-real * 7); charX = Math.min(charX, W - cw - 24);
      }
      // lean: upright on landing, winds back, then leans hard into the push, braces back in the skid
      const leanTarget = phase === "drop" ? 0 : phase === "look" ? (t > T.wind[0] ? -10 : 2) : phase === "strain" || phase === "push" ? 24 : phase === "skid" ? -14 : 0;
      lean += (leanTarget - lean) * clamp(dt * 12);

      // ---- squash and stretch, about the feet
      let sx = 1, sy = 1, y = 0;
      const fall = seg(t, ...T.drop);
      if (t < T.drop[1]) { y = -(1 - fall * fall) * (H * 0.75); sy = 1 + fall * 0.12; sx = 1 - fall * 0.06; } // stretched as it falls
      const land = t - T.drop[1];
      if (land >= 0 && land < 0.4) { const s = Math.exp(-land * 9) * Math.cos(land * 26); sy = 1 - 0.22 * s; sx = 1 + 0.16 * s; }
      if (t >= T.wind[0] && t < T.strain[0]) { const w = Math.sin(seg(t, ...T.wind) * Math.PI); sy -= 0.07 * w; sx += 0.04 * w; } // crouch
      const ex = seg(t, ...T.exit);
      if (t >= T.exit[0] - 0.15 && t < T.exit[0]) { const c = seg(t, T.exit[0] - 0.15, T.exit[0]); sy = 1 - 0.14 * Math.sin(c * Math.PI / 2); sx = 1 + 0.08 * c; }
      if (ex > 0) { sy = 1.18; sx = 0.9; y = -easeIn(ex) * H * 1.1; }

      char.style.transform = `translate3d(${charX}px,${y}px,0)`;
      rig.setAttribute("transform", `translate(52 156) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-52 -156)`);
      body.setAttribute("transform", `rotate(${lean.toFixed(2)} 52 104)`);
      for (const a of arms) a.setAttribute("transform", `rotate(${(lean - 24).toFixed(2)} 52 104)`);
      // eyes: glance at the wall, one blink while sizing it up, another when it's gone
      const blink = Math.abs(t - 0.82) < 0.06 || Math.abs(t - 3.2) < 0.06;
      eyes.setAttribute("transform", `translate(${phase === "look" ? 1.6 : 0} 0) translate(0 51) scale(1 ${blink ? 0.12 : 1}) translate(0 -51)`);

      el.dataset.phase = phase;
      el.classList.toggle("landed", land >= 0 && land < 0.35);
      if (t >= T.exit[1]) return finish();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
