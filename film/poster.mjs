// poster.mjs: one film frame with a play button on top, for the README link.
//   node poster.mjs <t> <out.jpg> [label]
// Uses the same page and browser as still.mjs, so the frame is exactly the film's.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { openFilm } from "./browser.mjs";

const [tArg, out, label = "Watch the film"] = process.argv.slice(2);
if (!tArg || !out) { console.error("usage: node poster.mjs <t> <out.jpg> [label]"); process.exit(2); }

const { browser, newPage } = await openFilm();
try {
  const page = await newPage();
  await page.evaluate(({ t, label }) => {
    window.seek(t);
    const o = document.createElement("div");
    o.style.cssText = "position:fixed;inset:0;z-index:99;display:flex;align-items:flex-end;justify-content:center;padding-bottom:70px;" +
      "background:linear-gradient(to top, rgba(0,0,0,.10), rgba(0,0,0,0) 30%)";
    o.innerHTML =
      '<div style="display:flex;align-items:center;gap:26px;padding:22px 40px 22px 22px;border-radius:999px;' +
      'background:rgba(17,17,17,.94);box-shadow:0 24px 70px rgba(0,0,0,.35)">' +
      '<div style="width:96px;height:96px;border-radius:50%;background:#cdf24f;display:flex;align-items:center;justify-content:center">' +
      '<svg width="40" height="44" viewBox="0 0 40 44"><path d="M6 3 L37 22 L6 41 Z" fill="#111"/></svg></div>' +
      '<div data-label style="font:600 44px/1 Geist, system-ui, sans-serif;color:#fff;letter-spacing:-.5px"></div></div>';
    o.querySelector("[data-label]").textContent = label;
    document.body.appendChild(o);
  }, { t: Number(tArg), label });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await page.screenshot({ type: "jpeg", quality: 86, animations: "disabled", caret: "hide" }));
  console.log(`wrote ${out} (t=${tArg})`);
} finally {
  await browser.close();
}
