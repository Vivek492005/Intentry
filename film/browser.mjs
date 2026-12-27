// browser.mjs: open film.html in headless Chrome through playwright-core.
// playwright-core is not a dependency of this repo. Install it anywhere and point FILM_TOOLS at that folder:
//   npm install --prefix <folder> playwright-core
//   FILM_TOOLS=<folder> node still.mjs 1.2 out/s_ask.png
// CHROME may name a Chrome or Edge executable; otherwise the usual install paths are tried.
// FILM_PAGE may name another page to open (for example ../teaser/teaser.html); the default is film.html.
// FILM_SIZE may set the frame size as WxH (1080x1920 for the vertical reel); the default is 1920x1080.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PAGE = process.env.FILM_PAGE ? resolve(process.env.FILM_PAGE) : join(here, "film.html");
const [VW, VH] = (process.env.FILM_SIZE || "1920x1080").split("x").map(Number);
if (!(VW > 0 && VH > 0)) throw new Error(`FILM_SIZE must look like 1080x1920, got ${process.env.FILM_SIZE}`);

function loadPlaywright() {
  const bases = [process.env.FILM_TOOLS && join(process.env.FILM_TOOLS, "x.js"), import.meta.url].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b)("playwright-core"); } catch {}
  }
  throw new Error("playwright-core not found. Install it and set FILM_TOOLS to its folder (see browser.mjs).");
}

function findChrome() {
  const c = [
    process.env.CHROME,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = c.find((p) => existsSync(p));
  if (!hit) throw new Error("No Chrome found. Set CHROME to a Chrome or Edge executable.");
  return hit;
}

export async function openFilm() {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: findChrome(), args: ["--force-color-profile=srgb", "--hide-scrollbars", "--disable-lcd-text"] });
  const newPage = async () => {
    const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.error("page error:", e.message));
    await page.goto(pathToFileURL(PAGE).href);
    await page.evaluate(() => window.filmReady);
    return page;
  };
  return { browser, newPage };
}

export const shot = async (page, t) => {
  await page.evaluate((x) => window.seek(x), t);
  return page.screenshot({ type: "png", animations: "disabled", caret: "hide" });
};
