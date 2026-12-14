// Opening loader (~2.6 s, once per browser session), in the editorial style of the rest of the page:
//   bars     on a dark screen, one thin bar per letter grows up from the baseline, staggered
//   letters  each bar widens into its letter of INTENTRY while the bar fades
//   lift     the letters slide up out of their mask and the dark panel lifts off the page;
//            the hero's own wordmark then grows out of bars the same way, so the two read as one move
// The head script adds html.intro (and paints a plain dark placeholder) only when the loader should play: not with
// prefers-reduced-motion, not twice in one session (add ?intro to the URL to see it again). Any click, key,
// wheel or touch skips it. If this module never runs, the head script drops the placeholder after 6 s on its own.

const WORD = "INTENTRY";
const LIFT_AT = 1950; // ms: the letters leave and the panel lifts
const REVEAL_AT = 2150; // ms: hand over to the page, so the hero animates while the panel is still lifting
const GONE_AT = 3100; // ms: the panel has left; remove it

/** Plays the loader if the head script asked for it. Resolves once the page starts to show (at once if there is none). */
export function playIntro() {
  const root = document.documentElement;
  if (!root.classList.contains("intro")) return Promise.resolve();
  try { sessionStorage.setItem("intentry-intro", "1"); } catch { /* private mode: it just plays again */ }

  const el = document.createElement("div");
  el.id = "intro";
  el.setAttribute("aria-hidden", "true");
  const letters = [...WORD].map((ch, i) => `<b style="--i:${i}"><span>${ch}</span></b>`).join("");
  el.innerHTML = `<div class="ld-panel"><div class="ld-word">${letters}</div><p class="ld-meta"><span>Intentry</span><span>write the rule once</span></p></div>`;
  document.body.append(el);
  root.classList.remove("intro"); // the real panel now covers the page; drop the placeholder

  return new Promise((resolve) => {
    let revealed = false, gone = false;
    const timers = [];
    const reveal = () => { if (revealed) return; revealed = true; resolve(); };
    const remove = () => { if (gone) return; gone = true; timers.forEach(clearTimeout); el.remove(); };
    const lift = () => el.classList.add("lift");
    const skip = () => {
      for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.removeEventListener(ev, skip);
      el.classList.add("skip");
      reveal();
      timers.push(setTimeout(remove, 450));
    };
    for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(ev, skip, { passive: true });
    // start on the next frame, so the first state is painted before the animation runs
    requestAnimationFrame(() => el.classList.add("run"));
    timers.push(setTimeout(lift, LIFT_AT));
    timers.push(setTimeout(reveal, REVEAL_AT));
    timers.push(setTimeout(() => {
      for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.removeEventListener(ev, skip);
      remove();
    }, GONE_AT));
  });
}
