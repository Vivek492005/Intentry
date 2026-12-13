// Opening intro (~3 s, once per browser session): a pencil, drawn by hand, shoves the ink wall off the page.
// The head script adds html.intro (and paints a plain ink wall) only when the intro should play: not with
// prefers-reduced-motion, not twice in one session (add ?intro to the URL to see it again). Any click, key,
// wheel or touch skips it. If this module never runs, the head script drops the wall after 6 s on its own.

const INK = "#1f1c17", PAPER = "#fbf7ee", ERASER = "#e3a397";

// the pencil, leaning into the push; its hands sit on the right edge of the drawing (x≈116), which rides the wall's edge
const PENCIL = `
<svg class="pencil" viewBox="0 0 120 160" aria-hidden="true">
  <defs>
    ${[1, 2, 3].map((s) => `<filter id="sk${s}" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="${s * 7}"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>`).join("")}
    <pattern id="hatch" width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><line x1="0" y1="0" x2="0" y2="4.5" stroke="${INK}" stroke-width="1.1" opacity=".55"/></pattern>
  </defs>
  <g class="sketch" filter="url(#sk1)" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <ellipse cx="48" cy="156" rx="30" ry="3.2" fill="url(#hatch)" stroke="none" opacity=".8"/>
    <!-- far arm, behind the body -->
    <path d="M78 80 Q96 86 114 84" opacity=".55"/>
    <circle cx="115" cy="84" r="3.4" fill="${PAPER}" opacity=".7"/>
    <!-- legs swing from the hip -->
    <g transform="translate(52 104)"><g class="leg leg-a"><path d="M0 0 L5 24 L0 48"/><path d="M-2 49 Q6 46 12 50 Q6 54 -3 52 Z" fill="${INK}"/></g></g>
    <g transform="translate(52 104)"><g class="leg leg-b"><path d="M0 0 L5 24 L0 48"/><path d="M-2 49 Q6 46 12 50 Q6 54 -3 52 Z" fill="${INK}"/></g></g>
    <!-- body: a pencil standing on its point, tipped 22° into the wall -->
    <g transform="rotate(22 52 104)">
      <path d="M44 104 L52 122 L60 104" fill="${PAPER}"/>
      <path d="M49.5 116 L52 122 L54.5 116 Z" fill="${INK}"/>
      <rect x="35" y="30" width="34" height="74" rx="2" fill="${PAPER}"/>
      <rect x="57" y="30" width="12" height="74" fill="url(#hatch)" stroke="none"/>
      <path d="M46 31 V103 M57 31 V103" stroke-width="1.3" opacity=".6"/>
      <rect x="34" y="21" width="36" height="10" rx="1.5" fill="${PAPER}"/>
      <path d="M38 22 V30 M42 22 V30 M46 22 V30" stroke-width="1.1" opacity=".7"/>
      <path d="M36 21 Q36 6 52 6 Q68 6 68 21 Z" fill="${ERASER}"/>
      <!-- face: gritted, determined -->
      <g class="face">
        <path d="M58 44 L66 46" stroke-width="2.2"/>
        <path d="M47 45 L54 44" stroke-width="2.2"/>
        <ellipse cx="62" cy="51" rx="2" ry="2.6" fill="${INK}" stroke="none"/>
        <ellipse cx="51" cy="51" rx="2" ry="2.6" fill="${INK}" stroke="none"/>
        <rect x="52" y="59" width="12" height="6" rx="2" fill="${PAPER}" stroke-width="1.8"/>
        <path d="M55 59 V65 M58 59 V65 M61 59 V65" stroke-width="1"/>
      </g>
    </g>
    <!-- near arm, in front -->
    <path d="M82 74 Q98 72 114 70"/>
    <circle cx="115" cy="70" r="3.6" fill="${PAPER}"/>
    <!-- effort -->
    <g class="effort"><path d="M70 6 q4 -4 8 0"/><path d="M80 12 q5 -3 8 2"/><path d="M90 24 q2 3 0 6 q-3 -2 0 -6" fill="${PAPER}" stroke-width="1.6"/></g>
    <g class="puffs"><circle class="puff p1" cx="34" cy="152" r="4"/><circle class="puff p2" cx="26" cy="150" r="3"/><circle class="puff p3" cx="40" cy="154" r="2.5"/></g>
  </g>
</svg>`;

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Plays the intro if the head script asked for it. Resolves once the page is uncovered (at once if there is no intro). */
export function playIntro() {
  const root = document.documentElement;
  if (!root.classList.contains("intro")) return Promise.resolve();
  try { sessionStorage.setItem("intentry-intro", "1"); } catch { /* private mode: it just plays again */ }

  const el = document.createElement("div");
  el.id = "intro";
  el.innerHTML = `<div class="intro-wall" aria-hidden="true"><span class="intro-word">intentry</span></div><div class="intro-char" aria-hidden="true">${PENCIL}</div><button class="intro-skip" type="button">Skip intro</button>`;
  document.body.append(el);
  root.classList.remove("intro"); // the real wall now covers the page; drop the placeholder

  const wall = el.querySelector(".intro-wall"), char = el.querySelector(".intro-char"), sketch = el.querySelector(".sketch");

  return new Promise((resolve) => {
    let done = false, raf = 0, boil = 0;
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
    setTimeout(finish, 4500); // hard stop, even if frames are throttled

    // the lines "boil" like hand-drawn animation: a new wobble six times a second
    let take = 1;
    boil = setInterval(() => { take = (take % 3) + 1; sketch.setAttribute("filter", `url(#sk${take})`); }, 160);

    const frame = (now) => {
      const t = (now - t0) / 1000;
      const W = window.innerWidth, cw = char.offsetWidth;
      let x, phase;
      const gap = Math.max(0.2 * W, cw * 1.05); // the first, hard-won gap: wide enough to show the whole pencil
      if (t < 0.9) {            // strain: the wall barely gives, and shakes
        x = easeOut(t / 0.9) * gap + Math.sin(t * 70) * 2.2;
        phase = "strain";
      } else if (t < 1.15) {    // a breath
        x = gap - easeOut((t - 0.9) / 0.25) * 6;
        phase = "strain";
      } else {                  // the shove: off it goes, pencil and all
        const u = clamp((t - 1.15) / 1.65);
        x = gap - 6 + easeInOut(u) * (W - gap + cw + 40);
        phase = "push";
      }
      wall.style.transform = `translate3d(${x}px,0,0)`;
      char.style.transform = `translate3d(${x - cw + 4}px,0,0)`;
      el.dataset.phase = phase;
      if (t >= 2.8) return finish();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}

