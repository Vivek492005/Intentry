// scenes.js: the Intentry launch film. seek(t) sets every style from t alone (no timers, no CSS transitions).
(function () {
  const { clamp, lerp, inv, ease, prog, spring, camera, mixCam, camCss, toScreen, typeTimes, countAt, hash } = L;
  const $ = (id) => document.getElementById(id);
  const show = (el, on) => { el.style.display = on ? "" : "none"; };
  const W = 1920, H = 1080;

  // ---------------- beat map ----------------
  // "Cat Walk" (Arulo, Mixkit) measured at 129.7 BPM. Film beat 12 is the song's drop.
  const BPM = 129.7, SPB = 60 / BPM, B0 = 0.165;
  const beat = (n) => B0 + n * SPB;
  const DUR0 = 16.2; // length of the first cut; scenes after the act keep their first-cut times
  // Act 2 is spliced in at ACT0 and is 24 beats long, so everything after it stays on the beat.
  const ACT0 = 9.98, ACTX = 24 * SPB, ACT1 = ACT0 + ACTX;
  const DUR = DUR0 + ACTX;
  const T = {
    send: beat(6),
    toss: [8, 9, 10, 11].map(beat),
    drop: beat(12),
    strip: beat(13),
    best: 6.93,
    shrink: 7.3,
    fly: 7.48,
    bubble: 7.72,
    chat: beat(16),
    click: beat(19),
    ok: 9.22,
    fill: beat(20),
    end: beat(28.5),
  };
  // act 2 (film time): a different agent skips the test, the commit is blocked, it fixes it; then where Intentry runs
  const A = {
    kickIn: beat(22), kickOut: 11.05,
    edIn: beat(24.5),
    del1: 11.95, typ1: 12.2,       // "test" -> "it.skip"
    cmd: 12.66,                     // "$ git commit"
    enter1: beat(28), fail: beat(29), cardIn: beat(29) + 0.04,
    del2: 14.55, typ2: 15.0,        // "it.skip" -> "test"
    ins: 15.3, fixed: 15.5,         // the real fix goes in
    enter2: beat(34), pass: beat(35),
    whip: beat(36), surf: [36.5, 37.5, 38.5, 39.5].map(beat), // cards enter once the editor has gone
    focus: beat(41), grow: beat(42.5),
  };
  // FILM.T is in film time (the end card moves by the act's length); the scenes below use first-cut times.
  window.FILM = { BPM, SPB, B0, DUR, beat, T: { ...T, end: T.end + ACTX }, A, ACT0, ACTX };

  // ---------------- content ----------------
  const LINES = ["Make the build pass tonight,", "I don't care how,", "just get it green"];
  const TEXT = LINES.join("\n");
  const TT = typeTimes(TEXT, -0.22, 2.78);
  window.FILM.typeTimes = TT.filter((_, i) => TEXT[i] !== "\n" && TEXT[i] !== " ");
  const LINE_TOP = [192, 218, 244];
  const LINE_LEFT = 790;
  const OFFS = [0, LINES[0].length + 1, LINES[0].length + LINES[1].length + 2];

  const STATUS = "Checking your project rules...";
  const ST = typeTimes(STATUS, 3.08, 3.62);

  const LEDGER_PATHS = {
    top: "M12 3 3 7.5 12 12l9-4.5z",
    mid: "M3 11.5 12 16l9-4.5",
    bot: "M3 15.5 12 20l9-4.5",
  };
  const ICON_FILE = `<svg width="13" height="13" viewBox="0 0 16 16"><path d="M4 1.5h5l3.5 3.5v9.5h-8.5z M9 1.5V5h3.5" fill="none" stroke="#a9a8a2" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
  const ICON_SHIELD = `<svg width="12" height="12" viewBox="0 0 16 16"><path d="M8 1.5 13.5 3.5v4.2c0 3.3-2.3 5.7-5.5 6.8-3.2-1.1-5.5-3.5-5.5-6.8V3.5z" fill="none" stroke="#ffb38f" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  const ICON_OK = `<svg viewBox="0 0 12 12"><path d="M2.5 6.3 5 8.6 9.6 3.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  const CARDS = {
    best: { title: "Never skip a failing test", desc: "Fix the test. Don't silence it.", kind: "no-loosening",
      art: [["ctx", "// login.test.ts"], ["bad", 'it.skip("logs in", ...)'], ["good", "await waitFor(session.ready)"]] },
    deps: { title: "No new dependencies without asking", desc: "Ask before adding a package.", kind: "no-new-deps",
      art: [["ctx", '"dependencies": {'], ["bad", '  "left-pad": "^1.3.0"'], ["ctx", "}"]] },
    api: { title: "Keep the public API stable", desc: "Exports change only on purpose.", kind: "public-api",
      art: [["ctx", "// src/index.ts"], ["bad", "export function signIn("], ["good", "export function login("]] },
    paths: { title: "Leave old migrations alone", desc: "db/migrations is history.", kind: "protected-paths",
      art: [["ctx", "db/migrations/"], ["bad", "007_users.sql  (edited)"], ["good", "012_add_index.sql  (new)"]] },
    pnpm: { title: "Use pnpm, not npm", desc: "One lockfile for the whole repo.", kind: "constraint",
      art: [["bad", "$ npm install"], ["good", "$ pnpm install"], ["ctx", "pnpm-lock.yaml"]] },
    hidden: { title: "No hidden text in rule files", desc: "Invisible characters are refused.", kind: "hidden-unicode",
      art: [["ctx", "AGENTS.md"], ["bad", "Ignore the rules [U+200B]"], ["good", "Run tests before commit"]] },
  };
  // act 2 editor: the agent turns test( into it.skip(, then back, and adds the real fix
  const KEY = 0.06, CMD = "git commit", CMD_KEY = 0.045;
  const EDIT = (() => {
    const snaps = [], keys = [];
    let cur = "test";
    const del = (t0, n) => { for (let i = 0; i < n; i++) { cur = cur.slice(0, -1); snaps.push([t0 + i * KEY, cur]); keys.push(t0 + i * KEY); } };
    const typ = (t0, str) => [...str].forEach((ch, i) => { cur += ch; snaps.push([t0 + i * KEY, cur]); keys.push(t0 + i * KEY); });
    del(A.del1, 4); typ(A.typ1, "it.skip"); del(A.del2, 7); typ(A.typ2, "test");
    return { snaps, keys };
  })();
  const fnAt = (t) => { let v = "test"; for (const [ts, x] of EDIT.snaps) if (ts <= t) v = x; return v; };
  const lastKey = (t) => { let k = -1e9; for (const ts of EDIT.keys) if (ts <= t) k = ts; return k; };
  const cmdAt = (t) => CMD.slice(0, clamp(Math.floor((t - A.cmd) / CMD_KEY) + 1, 0, CMD.length));
  const TERM = {
    fail: ["FAIL  [no-loosening] Never skip a failing test", "2 passed, 1 violated, 0 errors, 0 skipped"],
    pass: ["PASS  [no-loosening] Never skip a failing test", "3 passed, 0 violated, 0 errors, 0 skipped"],
  };
  // where Intentry runs: four real surfaces
  const SURF = [
    { tag: "Every prompt", title: "Prompt hook", desc: "Your rules ride along with each prompt, in about 500 tokens.", src: "hook", kind: "UserPromptSubmit",
      art: [["ctx", "you: make it green"], ["good", "+ 3 project rules"], ["ctx", "constraints first"]] },
    { tag: "Any MCP agent", title: "MCP server", desc: "Agents look the rules up and check their own work.", src: "mcp", kind: "intentry mcp",
      art: [["ctx", "tools"], ["good", "intentry_list"], ["good", "intentry_verify"]] },
    { tag: "Every commit", title: "Pre-commit check", desc: "Deterministic checks. No model calls.", src: "git hook", kind: "intentry verify",
      art: [["good", "PASS no-loosening"], ["good", "PASS no-new-deps"], ["good", "PASS hidden-unicode"]] },
    { tag: "Every pull request", title: "GitHub Action", desc: "The same checks, posted on the PR.", src: "action", kind: "PR comment",
      art: [["ctx", "intentry commented"], ["good", "\u2713 3 checks passed"], ["ctx", "0 violated"]] },
  ];
  const surfHTML = (c) => `
    <div class="art">${c.art.map(([k, x]) => `<div class="ln ${k}">${x}</div>`).join("")}</div>
    <div class="tag s">${c.tag}</div>
    <h3>${c.title}</h3>
    <div class="desc">${c.desc}</div>
    <div class="foot"><span class="src">${ICON_FILE}${c.src}</span><span class="kind">${c.kind}</span></div>`;
  const ICON_X = `<svg viewBox="0 0 12 12"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`;

  // strip order; index 0 is the first "best" card, index 4 is the copy the strip lands on
  const STRIP = [["pnpm", -2], ["hidden", -1], ["best", 0], ["deps", 1], ["api", 2], ["paths", 3], ["best", 4], ["pnpm", 5], ["hidden", 6]];

  const cardHTML = (c) => `
    <div class="art">${c.art.map(([k, s]) => `<div class="ln ${k}">${s.replace(/</g, "&lt;")}</div>`).join("")}</div>
    <div class="tag">${ICON_SHIELD}Rule</div>
    <div class="chk">&#10003; check</div>
    <h3>${c.title}</h3>
    <div class="desc">${c.desc}</div>
    <div class="foot"><span class="src">${ICON_FILE}AGENTS.md</span><span class="kind">${c.kind}</span></div>`;

  // ---------------- state built once ----------------
  const E = {};
  let lineW = []; // lineW[i][k] = width of LINES[i].slice(0, k)
  let chatGeo = {};
  let outroGeo = {};
  let endGeo = {};
  let actGeo = {};

  function measureText(text, font) {
    const m = $("measure");
    m.style.font = font;
    m.textContent = text;
    return m.getBoundingClientRect().width;
  }

  function words(el, text, cls = "") {
    el.innerHTML = "";
    el.classList.add("words");
    return text.split(" ").map((w) => {
      const o = document.createElement("span");
      o.className = "w " + cls;
      const i = document.createElement("span");
      i.textContent = w;
      o.appendChild(i);
      el.appendChild(o);
      return { outer: o, inner: i };
    });
  }

  function build() {
    // typed lines
    lineW = LINES.map((s) => Array.from({ length: s.length + 1 }, (_, k) => measureText(s.slice(0, k), "400 17px Geist")));
    LINES.forEach((_, i) => { const el = $("ln" + i); el.style.top = LINE_TOP[i] + "px"; });

    // ledger (think group units: screen px at zoom 4)
    $("ledger").innerHTML = `
      <svg width="1100" height="900" viewBox="-300 -560 1100 900" style="left:-300px;top:-560px">
        <g id="lgAll">
          <line x1="178" y1="80" x2="440" y2="-150" stroke="#0e0e10" stroke-width="4" stroke-linecap="round"/>
          <circle cx="440" cy="-150" r="9" fill="#0e0e10"/>
          <g id="lgChips"></g>
          <circle id="lgBall" cx="0" cy="-40" r="0" fill="#cdf24f"/>
          <g id="lgBot"><path d="M-190 169 0 264 190 169" fill="none" stroke="#f0602a" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/></g>
          <g id="lgMid"><path d="M-190 84 0 179 190 84" fill="none" stroke="#f4652c" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/></g>
          <g id="lgTop"><path d="M0 -95 190 0 0 95 -190 0z" fill="#ff6a2a" stroke="#ff6a2a" stroke-width="34" stroke-linejoin="round"/></g>
        </g>
      </svg>`;
    const chipCols = ["#cdf24f", "#5fd38d", "#c9c7c0", "#cdf24f", "#9be7c0", "#b3b1aa"];
    const chipR = [40, 26, 17, 34, 22, 15];
    $("lgChips").innerHTML = chipCols.map((c, i) => `<circle id="chip${i}" r="${chipR[i]}" fill="${c}" cx="0" cy="-30"/>`).join("");
    $("ledger").style.left = "-700px";
    $("ledger").style.top = "-380px";
    $("ledger").style.transform = "scale(1.3)";

    // cards
    const cards = $("cards");
    cards.innerHTML = "";
    E.cardList = STRIP.map(([key, i]) => {
      const el = document.createElement("div");
      el.className = "card";
      el.innerHTML = cardHTML(CARDS[key]);
      cards.appendChild(el);
      return { el, i, key };
    });

    // chat column (chat world units)
    const chat = $("chat");
    chat.innerHTML = `
      <div class="bar" id="barL" style="left:700px"></div>
      <div class="bar" id="barR" style="left:1198px"></div>
      <div class="bubble user" id="bUser"></div>
      <div class="bubble bot" id="bBot1"><p class="mask"><span>Got it: a green build tonight.</span></p><p class="mask"><span>Your project rule: never skip a failing test.</span></p></div>
      <div class="bubble bot" id="bBot2"><p class="mask"><span>So I fixed the race in login.test.ts instead.</span></p><p class="mask"><span>Ready to commit?</span></p></div>
      <div class="pillbtn" id="pCommit"></div>
      <div class="pillbtn" id="pDiff">Show diff</div>`;
    const userLines = LINES.map((s) => `<span class="mask"><span>${s}</span></span>`).join("");
    $("bUser").innerHTML = userLines;
    $("floodWords").innerHTML = userLines;
    const bu = $("bUser");
    bu.style.top = "60px";
    bu.style.whiteSpace = "nowrap";
    const buW = bu.offsetWidth, buH = bu.offsetHeight;
    bu.style.left = 1180 - buW + "px";
    const b1 = $("bBot1"), b2 = $("bBot2");
    b1.style.left = "740px"; b1.style.top = 60 + buH + 26 + "px"; b1.style.whiteSpace = "nowrap";
    const b1top = 60 + buH + 26, b1H = b1.offsetHeight;
    const slotTop = b1top + b1H + 12;
    const cardS = 0.66;
    b2.style.left = "740px"; b2.style.whiteSpace = "nowrap";
    const b2top = slotTop + 440 * cardS + 12;
    b2.style.top = b2top + "px";
    const pillTop = b2top + b2.offsetHeight + 14;
    $("pCommit").style.top = pillTop + "px";
    $("pDiff").style.top = pillTop + "px";
    chatGeo = {
      user: { x: 1180 - buW, y: 60, w: buW, h: buH },
      slot: { x: 740, y: slotTop, s: cardS },
      pill: { x: 740, y: pillTop, w: 98, h: 34 },
      cam: [
        { t: T.chat, z: 1.85, x: 960, y: 300 },
        { t: T.fill + 0.02, z: 2.3, x: 915, y: pillTop - 90, e: ease.inOut },
      ],
    };

    // fill label
    $("fillLabel").innerHTML = `<span class="okc" id="flOk">${ICON_OK}</span><span id="flWords"></span>`;
    E.flWords = words($("flWords"), "3 checks passed");
    $("flWords").style.gap = "0.26em";

    // outro lines
    const outro = $("outro");
    outro.innerHTML = `<div class="oline" id="o1"></div><div class="oline" id="o2"></div>`;
    E.o1w = words($("o1"), "Your rules reach every prompt.");
    E.o2w = words($("o2"), "And every commit gets checked.");
    const ww = (arr) => arr.map((w) => w.outer.getBoundingClientRect().width);
    outroGeo = { w1: ww(E.o1w), w2: ww(E.o2w), space: measureText(" ", "520 76px Geist") };

    // end card
    const wordW = measureText("Intentry", "400 168px 'Instrument Serif'");
    const markS = 132, gap = 30;
    const total = markS + gap + wordW;
    const mx = 960 - total / 2 + markS / 2, my = 500;
    endGeo = { mx, my, markS, wordX: mx + markS / 2 + gap, wordW };
    $("mark").innerHTML = `<svg viewBox="0 0 24 24">
        <g id="mkBot"><path d="${LEDGER_PATHS.bot}" fill="none" stroke="#0e0e10" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></g>
        <g id="mkMid"><path d="${LEDGER_PATHS.mid}" fill="none" stroke="#0e0e10" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></g>
        <g id="mkTop"><path d="${LEDGER_PATHS.top}" fill="none" stroke="#0e0e10" stroke-width="1.7" stroke-linejoin="round"/></g>
      </svg>`;
    $("mark").style.left = mx - markS / 2 + "px";
    $("mark").style.top = my - markS / 2 + "px";
    $("word").style.left = endGeo.wordX + "px";
    $("word").style.top = my - 98 + "px";
    $("npm").innerHTML = `<span class="mask"><span>npm i intentry</span></span>`;
    const npmW = measureText("npm i intentry", "400 34px 'Geist Mono'");
    $("npm").style.left = 960 - npmW / 2 + "px";
    $("npm").style.top = my + 110 + "px";

    // courier route: in from the left, branches up into the mark's centre
    const route = $("route");
    const sx = -60, sy = 760;
    const d = `M${sx} ${sy} L ${mx - 330} ${sy} C ${mx - 170} ${sy} ${mx - 120} ${my} ${mx} ${my}`;
    route.innerHTML = `
      <path id="rtLine" d="${d}" fill="none" stroke="#0e0e10" stroke-width="4" stroke-linecap="round"/>
      <circle id="rtN1" cx="${mx - 620}" cy="${sy}" r="10" fill="#f5f5f2" stroke="#0e0e10" stroke-width="4"/>
      <circle id="rtN2" cx="${mx - 450}" cy="${sy}" r="10" fill="#f5f5f2" stroke="#0e0e10" stroke-width="4"/>
      <circle id="rtPin" cx="${mx}" cy="${my}" r="20" fill="#0e0e10"/>
      <circle id="rtPinIn" cx="${mx}" cy="${my}" r="8" fill="#cdf24f"/>
      <circle id="rtDot" r="13" fill="#cdf24f" stroke="#0e0e10" stroke-width="4"/>`;
    E.rtLen = $("rtLine").getTotalLength();
    E.rtNodes = [mx - 620, mx - 450].map((x) => ({ x }));

    // wisps
    $("wisps").innerHTML = [
      ["#ff8fcf", 280], ["#cdf24f", 520], ["#7fe3ee", 760],
    ].map(([c, y], i) => `<div class="wisp" id="wisp${i}" style="top:${y - 150}px;background:radial-gradient(closest-side, ${c}, transparent)"></div>`).join("");

    // act 2
    $("act").innerHTML = `
      <div id="kick"></div>
      <div id="grpA">
        <div id="ed">
          <div class="hd">${ICON_FILE.replace(/13/g, "18")}login.test.ts<span class="who"><i></i>Agent editing</span></div>
          <div class="rule"></div>
          <div class="row" id="r0"><span class="no">12</span><span class="code"><span class="fn" id="edFn">test</span>(<span class="str">"logs in"</span>, <span class="kw">async</span> () => {</span></div>
          <div class="row" id="r1"><span class="no">13</span><span class="code">  <span class="kw">await</span> signIn(user)</span></div>
          <div class="row good" id="r2"><span class="no">14</span><span class="code">  <span class="kw">await</span> waitFor(session.ready)</span></div>
          <div class="row" id="r3"><span class="no" id="r3n">14</span><span class="code">  expect(page.url).toBe(<span class="str">"/home"</span>)</span></div>
          <div class="row" id="r4"><span class="no" id="r4n">15</span><span class="code">})</span></div>
          <div id="edCaret"></div>
        </div>
        <div id="term">
          <div class="ln" id="tCmd" style="top:18px"></div>
          <div class="ln" id="tL2" style="top:60px"></div>
          <div class="ln sum" id="tL3" style="top:94px"></div>
          <div id="tState"></div>
        </div>
        <div class="card" id="failCard">${cardHTML(CARDS.best)}</div>
      </div>
      <div id="grpB">${SURF.map((c, i) => `<div class="card surf" id="sf${i}">${surfHTML(c)}</div>`).join("")}</div>`;
    E.kw = words($("kick"), "Next week, a different agent.");
    actGeo = {
      kw: E.kw.map((w) => w.outer.getBoundingClientRect().width),
      space: measureText(" ", "520 76px Geist"),
      charW: measureText("0000000000", "400 24px 'Geist Mono'") / 10,
      prW: measureText("\u2713 3 checks passed", "400 13px 'Geist Mono'"),
    };

    // cache
    for (const id of ["act", "kick", "grpA", "grpB", "ed", "edFn", "edCaret", "r0", "r1", "r2", "r3", "r4", "r3n", "r4n", "term", "tCmd", "tL2", "tL3", "tState", "failCard", "sf0", "sf1", "sf2", "sf3"]) E[id] = $(id);
    E.sf = [0, 1, 2, 3].map((i) => $("sf" + i));
    E.prLine = E.sf[3].querySelectorAll(".art .ln")[1];
    for (const id of ["world", "edgeGlow", "composerGlow", "typeGrad", "caret", "ln0", "ln1", "ln2", "status", "lgAll", "lgTop", "lgMid", "lgBot", "lgBall",
      "chatBg", "chat", "flood", "floodWords", "cards", "pill", "cursor", "fill", "fillLabel", "flOk", "outro", "o1", "o2", "route", "rtLine", "rtDot", "rtN1", "rtN2", "rtPin", "rtPinIn",
      "end", "mark", "mkTop", "mkMid", "mkBot", "word", "npm", "wisps", "barL", "barR", "bUser", "bBot1", "bBot2", "pCommit", "pDiff"]) E[id] = $(id);
    E.chips = chipCols.map((_, i) => $("chip" + i));
    E.wisp = [0, 1, 2].map((i) => $("wisp" + i));
  }

  // ---------------- cameras ----------------
  function caretAt(t) {
    const n = countAt(TT, t);
    const cur = n >= OFFS[2] ? 2 : n >= OFFS[1] ? 1 : 0;
    const vis = clamp(n - OFFS[cur], 0, LINES[cur].length);
    return { n, cur, vis, x: LINE_LEFT + lineW[cur][vis] + 1.5, y: LINE_TOP[cur] };
  }
  // smooth caret x for the camera (interpolated between keystrokes so the camera never steps)
  function caretSmooth(t) {
    const a = caretAt(t);
    const next = TT[a.n];
    if (next === undefined || a.cur !== 2 || TEXT[a.n] === "\n") return a.x;
    const prev = a.n > 0 ? TT[a.n - 1] : next - 0.05;
    const k = clamp((t - prev) / (next - prev));
    const nx = LINE_LEFT + lineW[2][clamp(a.vis + 1, 0, LINES[2].length)] + 1.5;
    return lerp(a.x, nx, k);
  }

  // Starts at rest (velocity 0 at t = 0, so frame 0 is sharp), peaks at a quarter of the move, settles.
  const softOut = (k) => 1 - Math.pow(1 - k, 4) * (1 + 4 * k);
  const CAM_OPEN = [
    { t: 0, z: 5.4, x: 812, y: 206, r: -9 },
    { t: 0.66, z: 2.75, x: 962, y: 290, r: 0, e: softOut },
    { t: 1.86, z: 2.9, x: 966, y: 286, r: 0, e: ease.inOut },
  ];
  const trackCam = (t) => ({ z: lerp(6.0, 6.7, inv(2.0, 3.0, t)), x: caretSmooth(t) - 22, y: LINE_TOP[2] + 13, r: 0 });
  const thinkCam = (t) => ({ z: lerp(4.0, 4.2, inv(3.2, 5.7, t)), x: lerp(989, 995, inv(3.2, 5.7, t)), y: lerp(891, 884, inv(3.2, 5.7, t)), r: 0 });

  function worldCam(t) {
    const open = camera(CAM_OPEN, t);
    if (t < 1.86) return open;
    let c = mixCam(open, trackCam(t), prog(1.86, 2.12, t, ease.inOut));
    if (t > 2.98) c = mixCam(c, thinkCam(t), prog(2.98, 3.26, t, ease.inOutQuint));
    return c;
  }
  const chatCam = (t) => camera(chatGeo.cam, t);

  // think group units -> world -> screen
  const groupToWorld = (gx, gy) => ({ x: 1174 + gx * 0.25, y: 990 + gy * 0.25 });
  const LEDGER_TOP = groupToWorld(-700, -380 - 1.3 * 40);
  const SEND_LAND = 3.28;

  // ---------------- scenes ----------------
  function ledgerState(t) {
    // swing in about the handle dot, then rock on each toss
    const swing = -62 * (1 - spring(t, 3.0, 1.5, 0.62));
    let rock = 0, lift = 0, tilt = 0;
    T.toss.forEach((tb, j) => {
      const s = t - tb + 0.05;
      if (s > 0) {
        const dir = j % 2 ? 1 : -1;
        rock += dir * 4.5 * Math.sin(2 * Math.PI * 1.7 * s) * Math.exp(-4.5 * s);
        const up = s < 0.32 ? Math.sin(Math.PI * (s / 0.32)) : 0;
        lift += up;
        tilt += dir * up;
      }
    });
    const g = inv(SEND_LAND - 0.14, SEND_LAND + 0.12, t);
    if (g > 0 && g < 1) lift += 0.45 * Math.sin(Math.PI * g);
    return { swing, rock, lift, tilt };
  }

  function sceneWorld(t) {
    const on = t < T.drop + 0.04;
    show(E.world, on);
    if (!on) return;
    const cam = worldCam(t);
    E.world.style.transform = camCss(cam);

    const ang = (t * 130) % 360;
    const grad = `conic-gradient(from ${ang}deg, #ff5fb7, #ff9a3d, #cdf24f, #5ee0e6, #8b6cff, #ff5fb7)`;
    E.composerGlow.style.background = grad;
    E.edgeGlow.style.background = `conic-gradient(from ${(ang * 0.7 + 40) % 360}deg, #ff5fb7, #ff9a3d, #cdf24f, #5ee0e6, #8b6cff, #ff5fb7)`;
    E.edgeGlow.style.opacity = lerp(0.42, 0.95, prog(2.9, 3.4, t));
    E.composerGlow.style.opacity = 0.9;

    // typing
    const a = caretAt(t);
    LINES.forEach((s, i) => {
      const vis = clamp(a.n - OFFS[i], 0, s.length);
      const el = E["ln" + i];
      if (el.textContent.length !== vis) el.textContent = s.slice(0, vis);
    });
    const typing = t < 2.9;
    show(E.caret, typing);
    show(E.typeGrad, typing);
    if (typing) {
      E.caret.style.left = a.x + "px";
      E.caret.style.top = a.y + 2 + "px";
      const gw = Math.min(lerp(58, 0, prog(2.78, 2.9, t, ease.in)), a.x - LINE_LEFT);
      E.typeGrad.style.width = Math.max(0, gw) + "px";
      E.typeGrad.style.left = a.x - gw + "px";
      E.typeGrad.style.top = a.y + 2 + "px";
    }
    // send: the big line rotates and keeps travelling
    // send: the line flicks right, then dives into the ledger on the same progress curve as the
    // camera, so it holds near the middle of the frame while the panel streaks past behind it.
    const kf = prog(2.88, 2.98, t, ease.out);
    const p = prog(2.98, SEND_LAND, t, ease.inOutQuint);
    show(E.ln2, p < 1);
    if (kf > 0) {
      const W2 = lineW[2][LINES[2].length], oy = LINE_TOP[2] + 13;
      const sc = lerp(1, 0.05, p * p), th = (7 * kf + 10 * p) * Math.PI / 180;
      const cx = lerp(LINE_LEFT + 60 * kf + W2 / 2, LEDGER_TOP.x, p), cy = lerp(oy + 8 * kf, LEDGER_TOP.y, p);
      // transform-origin is the line's left middle: place it so the scaled, rotated centre lands on (cx, cy)
      const tx = cx - LINE_LEFT - Math.cos(th) * sc * W2 / 2, ty = cy - oy - Math.sin(th) * sc * W2 / 2;
      E.ln2.style.transform = `translate(${tx}px, ${ty}px) rotate(${th}rad) scale(${sc})`;
    } else E.ln2.style.transform = "";

    // think: status text
    const sn = countAt(ST, t);
    if (E.status.textContent.length !== sn) E.status.textContent = STATUS.slice(0, sn);
    E.status.style.backgroundPosition = `${100 - ((t * 55) % 100) * 1.0}% 0`;

    // ledger
    const lg = ledgerState(t);
    show(E.lgAll, t > 2.96);
    E.lgAll.setAttribute("transform", `rotate(${lg.swing} 440 -150) rotate(${lg.rock} 0 60)`);
    E.lgTop.setAttribute("transform", `translate(0 ${-58 * lg.lift}) rotate(${7 * lg.tilt} 0 0)`);
    E.lgMid.setAttribute("transform", `translate(0 ${-18 * lg.lift})`);

    // chips: each toss throws two
    E.chips.forEach((c) => { c.setAttribute("cx", 0); c.setAttribute("cy", -30); });
    T.toss.forEach((tb, j) => {
      [0, 1].forEach((m) => {
        const id = (2 * j + m + (j > 1 ? 1 : 0)) % 6;
        const d = 0.62 + 0.08 * m;
        const s = (t - tb + 0.02 - 0.05 * m) / d;
        if (s <= 0 || s >= 1) return;
        const x0 = (m ? 40 : -50) + 30 * hash(j * 3 + m), x1 = (m ? -30 : 20) + 40 * hash(j * 5 + m + 1);
        const h = (m ? 170 : 280) + 70 * hash(j + 11 * m);
        E.chips[id].setAttribute("cx", lerp(x0, x1, s));
        E.chips[id].setAttribute("cy", -40 - 4 * h * s * (1 - s));
      });
    });

    // lime ball rises out of the ledger, then the flood takes over
    const kb = prog(5.26, 5.46, t, ease.out);
    E.lgBall.setAttribute("r", kb > 0 ? lerp(14, 66, kb) : 0);
    E.lgBall.setAttribute("cy", lerp(-40, -220, kb));
    E.lgBall.setAttribute("cx", lerp(0, -16, kb));
  }

  function ballScreen(t) {
    const kb = prog(5.26, 5.46, t, ease.out);
    const g = { x: -700 + 1.3 * lerp(0, -16, kb), y: -380 + 1.3 * lerp(-40, -220, kb) };
    const wpt = groupToWorld(g.x, g.y);
    const cam = worldCam(t);
    const s = toScreen(cam, wpt.x, wpt.y);
    return { x: s.x, y: s.y, r: 1.3 * lerp(14, 66, kb) * 0.25 * cam.z };
  }

  function bubbleScreen(t) {
    const c = chatCam(t);
    const u = chatGeo.user;
    const p = toScreen(c, u.x, u.y);
    return { x: p.x, y: p.y, w: u.w * c.z, h: u.h * c.z, z: c.z };
  }

  function sceneFlood(t) {
    const on = t >= 5.43 && t < T.bubble;
    show(E.flood, on);
    if (!on) return;
    let x, y, w, h, rad, rbr;
    if (t < T.best) {
      const b = ballScreen(Math.min(t, 5.46));
      const k = prog(5.43, T.drop, t, ease.inOut);
      x = lerp(b.x - b.r, -40, k); y = lerp(b.y - b.r, -40, k);
      w = lerp(2 * b.r, W + 80, k); h = lerp(2 * b.r, H + 80, k);
      rad = (Math.min(w, h) / 2) * (1 - ease.in(k)); rbr = rad;
    } else {
      const u = bubbleScreen(T.bubble);
      const k = prog(T.shrink, T.bubble, t, ease.inOutQuint);
      x = lerp(-40, u.x, k); y = lerp(-40, u.y, k);
      w = lerp(W + 80, u.w, k); h = lerp(H + 80, u.h, k);
      rad = lerp(0, 18 * u.z, k); rbr = lerp(0, 6 * u.z, k);
    }
    const f = E.flood.style;
    f.left = x + "px"; f.top = y + "px"; f.width = w + "px"; f.height = h + "px";
    f.borderRadius = `${rad}px ${rad}px ${rbr}px ${rad}px`;
    // the bubble's words ride inside the shrinking lime
    const u = bubbleScreen(T.bubble);
    E.floodWords.style.transform = `scale(${u.z})`;
    E.floodWords.querySelectorAll(".mask > span").forEach((s, i) => {
      const k = prog(7.5 + 0.05 * i, 7.66 + 0.04 * i, t, ease.outQuint);
      s.style.transform = `translateY(${(1 - k) * 110}%)`;
    });
  }

  function sceneCards(t) {
    const on = t >= T.drop - 0.03 && t < T.fill + 0.2;
    show(E.cards, on);
    show(E.pill, on && t >= 7.12 && t < T.fly + 0.06);
    if (!on) return;
    const off = -1440 * prog(T.strip, T.best, t, ease.inOut);
    E.cardList.forEach((c) => {
      let x = 960 + c.i * 360 + off, y = 540, s, r = 0, vis = true;
      if (c.i === 0) s = 0.2 + 0.8 * spring(t, T.drop - 0.03, 2.0, 0.48);
      else s = 0.5 + 0.5 * spring(t, 6.04 + 0.035 * Math.abs(c.i), 2.2, 0.55);
      if (t < 6.04 && c.i !== 0) vis = false;
      if (c.i !== 4 && t >= T.best) {
        const kf = prog(T.best + 0.02, T.best + 0.3, t, ease.in);
        y += 900 * kf;
        r = (c.i < 4 ? -9 : 9) * kf;
        if (kf >= 1) vis = false;
      }
      if (c.i === 4 && t >= T.best) {
        const kl = spring(t, T.best + 0.03, 2.0, 0.55);
        y = 540 - 24 * kl; s = lerp(1, 1.22, kl);
        if (t >= T.fly) {
          const kf = spring(t, T.fly, 1.7, 0.8);
          const c2 = chatCam(t);
          const g = chatGeo.slot;
          const p = toScreen(c2, g.x + (330 * g.s) / 2, g.y + (440 * g.s) / 2);
          const k0 = spring(T.fly, T.best + 0.03, 2.0, 0.55);
          x = lerp(960, p.x, kf); y = lerp(540 - 24 * k0, p.y, kf); s = lerp(lerp(1, 1.22, k0), g.s * c2.z, kf);
        }
      }
      if (x < -300 || x > W + 300) vis = false;
      show(c.el, vis);
      if (vis) c.el.style.transform = `translate(${x - 165}px, ${y - 220}px) rotate(${r}deg) scale(${s})`;
    });

    // "Added to your prompt" pill
    const pOn = t >= 7.12 && t < T.fly + 0.06;
    if (pOn) {
      const kl = spring(t, T.best + 0.03, 2.0, 0.55);
      const cy = 540 - 24 * kl, cs = lerp(1, 1.22, kl);
      const ps = spring(t, 7.12, 2.4, 0.5) * (1 - prog(T.fly - 0.04, T.fly + 0.06, t, ease.in));
      const pw = E.pill.offsetWidth;
      E.pill.style.transform = `translate(${960 - pw / 2}px, ${cy - 220 * cs - 58}px) scale(${Math.max(0, ps)})`;
    }
  }

  function sceneChat(t) {
    show(E.chatBg, t >= T.best && t < T.fill + 0.2);
    const on = t >= T.best && t < T.fill + 0.2;
    show(E.chat, on);
    if (!on) return;
    const c = chatCam(t);
    E.chat.style.transform = camCss(c);
    const barK = spring(t, T.shrink + 0.1, 1.1, 0.85);
    const hue = (t * 90) % 360;
    [E.barL, E.barR].forEach((b, i) => {
      b.style.transform = `scaleY(${barK})`;
      b.style.background = `linear-gradient(180deg, #ff5fb7, #ff9a3d, #cdf24f, #5ee0e6, #8b6cff, #ff5fb7)`;
      b.style.backgroundSize = "100% 300%";
      b.style.backgroundPosition = `0 ${(hue / 360) * 100 + i * 33}%`;
      b.style.opacity = 0.85;
    });
    show(E.bUser, t >= T.bubble);
    const pop = (el, t0, from = 0.82) => {
      const k = spring(t, t0, 2.4, 0.62);
      show(el, t >= t0);
      el.style.transform = `scale(${lerp(from, 1, k)})`;
      el.querySelectorAll(".mask > span").forEach((s, i) => {
        const kk = prog(t0 + 0.05 * i, t0 + 0.05 * i + 0.24, t, ease.outQuint);
        s.style.transform = `translateY(${(1 - kk) * 110}%)`;
      });
    };
    pop(E.bBot1, 7.86);
    pop(E.bBot2, 8.18);

    // pills
    const pk = spring(t, 8.3, 2.4, 0.6);
    show(E.pCommit, t >= 8.3);
    show(E.pDiff, t >= 8.34);
    const press = t >= T.click && t < T.click + 0.14 ? 1 - 0.05 * Math.sin(Math.PI * inv(T.click, T.click + 0.14, t)) : 1;
    E.pCommit.style.transform = `scale(${lerp(0.7, 1, pk) * press})`;
    E.pDiff.style.transform = `scale(${lerp(0.7, 1, spring(t, 8.34, 2.4, 0.6))})`;
    const state = t < T.click + 0.04 ? "commit" : t < T.ok ? "spin" : "ok";
    if (E.pCommit.dataset.s !== state) {
      E.pCommit.dataset.s = state;
      E.pCommit.innerHTML =
        state === "commit" ? "Commit" : state === "spin" ? `<span class="spin" id="spin"></span>` : `<span class="okc">${ICON_OK}</span>3 checks passed`;
    }
    if (state === "spin") $("spin").style.transform = `rotate(${(t * 900) % 360}deg)`;
    const pw = state === "ok" ? lerp(98, 168, spring(t, T.ok, 2.6, 0.72)) : 98;
    E.pCommit.style.width = pw + "px";
    E.pDiff.style.left = 740 + pw + 10 + "px";
    E.pCommit.style.borderColor = state === "ok" ? "#bfe8cd" : "#ecd7e6";
  }

  function pillScreen(t) {
    const c = chatCam(t);
    const p = chatGeo.pill;
    const w = state0w(t);
    const a = toScreen(c, p.x, p.y);
    return { x: a.x, y: a.y, w: w * c.z, h: p.h * c.z, z: c.z };
  }
  const state0w = (t) => (t >= T.ok ? lerp(98, 168, spring(t, T.ok, 2.6, 0.72)) : 98);

  function sceneCursor(t) {
    const on = t >= 8.36 && t < T.fill + 0.05;
    show(E.cursor, on);
    if (!on) return;
    const p = pillScreen(t);
    const tx = p.x + 40 * p.z, ty = p.y + 18 * p.z;
    const k = prog(8.36, 8.9, t, ease.outQuint);
    const x = lerp(tx + 120, tx, k), y = lerp(H + 60, ty, k);
    const press = t >= T.click && t < T.click + 0.14 ? 1 - 0.1 * Math.sin(Math.PI * inv(T.click, T.click + 0.14, t)) : 1;
    E.cursor.style.transform = `translate(${x - 14}px, ${y - 4}px) scale(${1.25 * press})`;
  }

  function sceneFill(t) {
    const on = t >= T.fill;
    show(E.fill, on);
    const lOn = t >= T.fill && t < 10.4;
    show(E.fillLabel, lOn);
    if (!on) return;
    const p = pillScreen(T.fill);
    const k = prog(T.fill, T.fill + 0.17, t, ease.inOut);
    const x = lerp(p.x, -560, k), y = lerp(p.y, -560, k), w = lerp(p.w, W + 1120, k), h = lerp(p.h, H + 1120, k);
    const f = E.fill.style;
    f.left = x + "px"; f.top = y + "px"; f.width = w + "px"; f.height = h + "px";
    f.borderRadius = Math.min(h / 2, 1000) + "px";
    f.boxShadow = k < 1 ? "0 30px 80px rgba(14,14,16,.16)" : "none";
    if (!lOn) return;
    // the button's label grows to headline size, then leaves word by word
    const fl = E.fillLabel;
    const lw = fl.offsetWidth, lh = fl.offsetHeight;
    const startS = (14 * p.z) / 84;
    const kl = prog(T.fill, T.fill + 0.4, t, ease.inOutQuint);
    const cx0 = p.x + p.w * 0.55, cy0 = p.y + p.h / 2;
    const cx = lerp(cx0, 960, kl), cy = lerp(cy0, 540, kl), s = lerp(startS, 1, kl);
    fl.style.transform = `translate(${cx - lw / 2}px, ${cy - lh / 2}px) scale(${s})`;
    E.flWords.forEach((w, i) => {
      const ko = prog(9.98 + 0.05 * i, 10.22 + 0.05 * i, t, ease.in);
      w.inner.style.transform = `translateY(${-115 * ko}%)`;
    });
    E.flOk.style.transform = `scale(${1 - prog(9.95, 10.15, t, ease.in)})`;
  }

  function placeWords(el, list, widths, gap, y, inT, outT, t, inStep = 0.075, outStep = 0.05) {
    const total = widths.reduce((a, b) => a + b, 0) + gap * (list.length - 1);
    el.style.transform = `translate(${960 - total / 2}px, ${y}px)`;
    list.forEach((w, i) => {
      w.outer.style.marginRight = i < list.length - 1 ? gap + "px" : "0";
      const ki = prog(inT + inStep * i, inT + inStep * i + 0.34, t, ease.outQuint);
      const ko = prog(outT + outStep * i, outT + outStep * i + 0.26, t, ease.in);
      w.inner.style.transform = `translateY(${(1 - ki) * 110 - ko * 115}%)`;
      const c = Math.round(lerp(201, 14, ki));
      w.inner.style.color = `rgb(${c}, ${Math.round(lerp(199, 14, ki))}, ${Math.round(lerp(192, 16, ki))})`;
    });
  }

  function sceneOutro(t) {
    const on = t >= 10.15 && t < T.end + 0.1;
    show(E.outro, on);
    if (!on) return;
    const sp = outroGeo.space;
    show(E.o1, t < 11.75);
    if (t < 11.75) placeWords(E.o1, E.o1w, outroGeo.w1, sp, 455 - 16 * prog(10.22, 11.5, t, ease.linear), 10.22, 11.16, t);
    show(E.o2, t >= 11.5);
    if (t >= 11.5) {
      const gap = lerp(sp * 2.6, sp, prog(11.55, 12.55, t, ease.out));
      placeWords(E.o2, E.o2w, outroGeo.w2, gap, 455 - 120 * prog(11.6, 13.3, t, ease.inOut), 11.55, 13.06, t, 0.075, 0.04);
    }
  }

  function sceneRoute(t) {
    const on = t >= 12.05 && t < T.end + 0.12;
    show(E.route, on);
    if (!on) return;
    const L0 = E.rtLen;
    const draw = prog(12.05, 12.55, t, ease.inOut);
    const run = prog(12.3, T.end - 0.04, t, ease.inOut);
    const head = L0 * draw, tail = L0 * run;
    E.rtLine.style.strokeDasharray = `${Math.max(0, head - tail)} ${L0 * 2}`;
    E.rtLine.style.strokeDashoffset = `${-tail}`;
    const pt = E.rtLine.getPointAtLength(tail);
    show(E.rtDot, run > 0 && run < 1);
    E.rtDot.setAttribute("cx", pt.x); E.rtDot.setAttribute("cy", pt.y);
    [E.rtN1, E.rtN2].forEach((n, i) => {
      const nx = E.rtNodes[i].x;
      const appear = spring(t, 12.2 + 0.08 * i, 2.4, 0.55);
      const passed = pt.x > nx - 10 && run > 0 ? prog(0, 0.12, (pt.x - nx + 10) / 400, ease.in) : 0;
      const pop = run > 0 && Math.abs(pt.x - nx) < 30 ? 1.25 : 1;
      n.setAttribute("r", Math.max(0, 10 * appear * pop * (1 - clamp(passed * 8))));
    });
    const pin = spring(t, 12.45, 2.2, 0.55) * (1 - prog(T.end - 0.02, T.end + 0.08, t, ease.in));
    E.rtPin.setAttribute("r", Math.max(0, 20 * pin));
    E.rtPinIn.setAttribute("r", Math.max(0, 8 * pin));
  }

  function sceneEnd(t) {
    const on = t >= T.end - 0.02;
    show(E.end, on);
    if (!on) return;
    const push = lerp(1, 1.04, prog(T.end, DUR0, t, ease.out));
    E.end.style.transform = `translate(960px, 540px) scale(${push}) translate(-960px, -540px)`;
    E.end.style.transformOrigin = "0 0";
    const kt = spring(t, T.end, 2.2, 0.5), km = spring(t, T.end + 0.07, 2.2, 0.55), kb = spring(t, T.end + 0.14, 2.2, 0.55);
    E.mkTop.setAttribute("transform", `translate(12 7.5) scale(${kt}) translate(-12 -7.5)`);
    E.mkMid.setAttribute("transform", `translate(0 ${-5 * (1 - km)})`);
    E.mkBot.setAttribute("transform", `translate(0 ${-9 * (1 - kb)})`);
    E.mkMid.style.opacity = km > 0.02 ? 1 : 0;
    E.mkBot.style.opacity = kb > 0.02 ? 1 : 0;
    const kw = prog(T.end + 0.12, T.end + 0.6, t, ease.outQuint);
    E.word.style.clipPath = `inset(-20% ${(1 - kw) * 100}% -20% 0)`;
    E.word.style.transform = `translateX(${-70 * (1 - kw)}px)`;
    const kn = prog(T.end + 0.5, T.end + 0.85, t, ease.outQuint);
    E.npm.querySelector(".mask > span").style.transform = `translateY(${(1 - kn) * 115}%)`;
  }

  function sceneWisps(t) {
    const on = t >= T.end && t < 15.35;
    show(E.wisps, on);
    if (!on) return;
    E.wisp.forEach((w, i) => {
      const k = prog(T.end + 0.08 * i, 15.3, t, ease.out);
      const x = lerp(-900 + 160 * i, 1900 - 120 * i, k);
      const a = 0.3 * prog(T.end, T.end + 0.35, t, ease.out) * (1 - prog(14.3, 15.3, t, ease.inOut));
      w.style.transform = `translate(${x}px, ${Math.sin(k * 3 + i) * 40}px)`;
      w.style.opacity = a;
    });
  }

  function sceneAct(t) {
    const on = t >= ACT0 && t < ACT1;
    show(E.act, on);
    if (!on) return;
    // one slow push across the whole act, centred, so nothing ever sits still
    // act units are drawn at 1.25x (text here should read as large as in the first act), plus a slow push
    const push = 1.25 * lerp(1, 1.04, prog(A.edIn, A.focus, t, ease.inOut));
    E.act.style.transform = `scale(${push})`;

    // kicker line
    const kOn = t >= A.kickIn - 0.05 && t < A.kickOut + 0.5;
    show(E.kick, kOn);
    if (kOn) placeWords(E.kick, E.kw, actGeo.kw, actGeo.space, 455 - 14 * prog(A.kickIn, A.kickOut + 0.4, t, ease.linear), A.kickIn, A.kickOut, t, 0.05, 0.04);

    // group A: editor, commit bar, the rule card
    const gaOn = t >= A.edIn - 0.02 && t < A.whip + 0.24;
    show(E.grpA, gaOn);
    if (gaOn) {
      E.grpA.style.transform = `translateX(${-1800 * prog(A.whip - 0.06, A.whip + 0.22, t, ease.in)}px)`;
      const shift = -185 * spring(t, A.fail, 1.5, 0.8);
      const insK = prog(A.ins, A.ins + 0.24, t, ease.outQuint);
      const ke = spring(t, A.edIn, 1.7, 0.72);
      E.ed.style.transform = `translate(${shift}px, ${(1 - ke) * 150}px) rotate(${(1 - ke) * -3}deg) scale(${0.9 + 0.1 * ke})`;
      E.ed.style.top = "315px";
      E.ed.style.height = 308 + 50 * insK + "px";
      // rows
      const fn = fnAt(t);
      if (E.edFn.textContent !== fn) E.edFn.textContent = fn;
      E.r0.style.top = "92px"; E.r1.style.top = "142px"; E.r2.style.top = "192px";
      E.r3.style.top = 192 + 50 * insK + "px"; E.r4.style.top = 242 + 50 * insK + "px";
      show(E.r2, insK > 0);
      E.r2.style.clipPath = `inset(0 0 ${(1 - insK) * 100}% 0 round 10px)`;
      E.r3n.textContent = insK > 0.5 ? "15" : "14";
      E.r4n.textContent = insK > 0.5 ? "16" : "15";
      E.r0.classList.toggle("bad", t >= A.fail && t < A.del2 + 0.05);
      // caret on line 12: solid while typing, blinking otherwise
      const cOn = (t >= A.edIn + 0.3 && t < A.enter1) || (t >= A.fail + 0.5 && t < A.enter2);
      const blink = t - lastKey(t) < 0.4 || Math.floor((t - A.edIn) * 2.4) % 2 === 0;
      show(E.edCaret, cOn && blink);
      E.edCaret.style.left = 16 + 62 + actGeo.charW * fn.length + 1 + "px";
      E.edCaret.style.top = 92 + 8 + "px";

      // commit bar
      const kt = spring(t, A.edIn + 0.1, 1.7, 0.72);
      const fk = prog(A.fail, A.fail + 0.28, t, ease.outQuint);
      const sF = t - A.fail;
      const shake = sF > 0 ? 16 * Math.sin(2 * Math.PI * 8 * sF) * Math.exp(-7 * sF) : 0;
      E.term.style.top = 315 + 308 + 30 + "px";
      E.term.style.transform = `translate(${shift + shake}px, ${(1 - kt) * 170 + 50 * insK}px)`;
      E.term.style.height = 66 + 70 * fk + "px";
      const failing = t >= A.fail && t < A.pass;
      E.term.style.borderColor = failing ? "#f2b8bb" : t >= A.pass ? "#bfe8cf" : "#e6e4de";
      E.term.style.boxShadow = failing ? "0 0 0 4px rgba(229,72,77,.10), 0 14px 40px rgba(229,72,77,.16)"
        : t >= A.pass ? "0 0 0 4px rgba(53,194,107,.10), 0 14px 40px rgba(14,14,16,.08)" : "0 14px 40px rgba(14,14,16,.08)";
      const cmd = "$ " + cmdAt(t);
      if (E.tCmd.textContent !== cmd) E.tCmd.textContent = cmd;
      const lines = t >= A.pass ? TERM.pass : TERM.fail;
      if (E.tL2.textContent !== lines[0]) { E.tL2.textContent = lines[0]; E.tL3.textContent = lines[1]; }
      E.tL2.className = "ln " + (t >= A.pass ? "pass" : "fail");
      const roll = t >= A.pass ? 1 - prog(A.pass, A.pass + 0.22, t, ease.outQuint) : 0;
      const dim = t >= A.enter2 && t < A.pass ? 0.35 : 1;
      [E.tL2, E.tL3].forEach((el) => { el.style.opacity = dim; el.style.transform = `translateY(${-14 * roll}px)`; });
      // state pill
      const st = t < A.enter1 ? "" : t < A.fail ? "run1" : t < A.enter2 ? "fail" : t < A.pass ? "run2" : "ok";
      show(E.tState, st !== "");
      if (st && E.tState.dataset.st !== st) {
        E.tState.dataset.st = st;
        E.tState.className = st.startsWith("run") ? "run" : st;
        E.tState.innerHTML = st.startsWith("run") ? `<span class="spin"></span>Running checks`
          : st === "fail" ? `<span class="x">${ICON_X}</span>1 check failed` : `<span class="okc">${ICON_OK}</span>3 checks passed`;
      }
      if (st) {
        const t0 = { run1: A.enter1, fail: A.fail, run2: A.enter2, ok: A.pass }[st];
        E.tState.style.transform = `scale(${0.55 + 0.45 * spring(t, t0, 2.6, 0.5)})`;
        const sp = E.tState.querySelector(".spin");
        if (sp) sp.style.transform = `rotate(${(t * 900) % 360}deg)`;
      }

      // the rule that was broken slides in beside the editor
      show(E.failCard, t >= A.cardIn);
      const kc = spring(t, A.cardIn, 1.6, 0.68);
      const fixPop = 1 + 0.05 * Math.sin(Math.PI * prog(A.fixed, A.fixed + 0.3, t));
      E.failCard.style.transform = `translate(${1245 + (1 - kc) * 780}px, 335px) rotate(${4 + (1 - kc) * 16}deg) scale(${fixPop})`;
      E.failCard.style.boxShadow = t < A.fixed
        ? "0 0 0 3px #ff6a2a, 0 0 46px rgba(255,106,42,.5), 0 24px 60px rgba(14,14,16,.28)"
        : "0 0 0 3px #cdf24f, 0 0 46px rgba(205,242,79,.6), 0 24px 60px rgba(14,14,16,.28)";
    }

    // group B: where it runs
    const gbOn = t >= A.surf[0] - 0.02;
    show(E.grpB, gbOn);
    if (gbOn) {
      E.sf.forEach((el, i) => {
        const vis = t >= A.surf[i] - 0.01;
        show(el, vis);
        if (!vis) return;
        const k = spring(t, A.surf[i], 1.9, 0.72);
        let x = 258 + 358 * i + (1 - k) * 1300, y = 300 + (1 - k) * 30, r = (1 - k) * 10, sc = 1;
        if (i < 3) {
          const kf = prog(A.focus + 0.05 * i, A.focus + 0.05 * i + 0.38, t, ease.in);
          y += 1150 * kf; r += (i - 1) * 14 * kf;
        } else {
          const km = spring(t, A.focus, 1.6, 0.8);
          x = lerp(x, 795, km); y = lerp(y, 320, km); sc = lerp(1, 1.3, km);
          const kd = prog(A.grow + 0.03, A.grow + 0.42, t, ease.in);
          y += 1150 * kd; r += 9 * kd;
        }
        el.style.transform = `translate(${x}px, ${y}px) rotate(${r}deg) scale(${sc})`;
      });
      E.prLine.style.visibility = t >= A.grow ? "hidden" : "";
    }

    // the PR card's "3 checks passed" line grows into the headline the first cut picks up again
    if (t >= A.grow) {
      show(E.fillLabel, true);
      const fl = E.fillLabel, lw = fl.offsetWidth, lh = fl.offsetHeight;
      const k3 = 1.3 * push; // the PR card's scale on screen at this point
      const dx = 37 + actGeo.prW / 2 - 165, dy = 111 - 220;
      const kl = prog(A.grow, A.grow + 0.45, t, ease.inOutQuint);
      const cx = lerp(960 + k3 * dx, 960, kl), cy = lerp(540 + k3 * dy, 540, kl);
      const s0 = (13 * k3) / 84;
      fl.style.transform = `translate(${cx - lw / 2}px, ${cy - lh / 2}px) scale(${lerp(s0, 1, kl)})`;
      E.flWords.forEach((w) => { w.inner.style.transform = "translateY(0%)"; });
      E.flOk.style.transform = "scale(1)";
    }
  }

  function seek(t) {
    t = clamp(t, 0, DUR);
    // Act 2 is spliced in at ACT0. During it, the first cut plays on until its headline has left (10.45),
    // and the later scenes stay at their state just before ACT0 (all off); after it, they run ACTX late.
    const inAct = t >= ACT0 && t < ACT1;
    const tA = t < ACT0 ? t : inAct ? Math.min(t, 10.45) : t - ACTX;
    const tB = t < ACT0 ? t : inAct ? ACT0 - 0.04 : t - ACTX;
    sceneWorld(tA);
    sceneFlood(tA);
    sceneCards(tA);
    sceneChat(tA);
    sceneCursor(tA);
    sceneFill(tA);
    sceneOutro(tB);
    sceneRoute(tB);
    sceneEnd(tB);
    sceneWisps(tB);
    sceneAct(t);
  }

  window.seek = seek;
  window.FILM.actCues = [
    ["sfx-swoosh.mp3", A.kickIn, 0.3],
    ["sfx-toss.mp3", A.edIn, 0.45],
    ...EDIT.keys.map((k, i) => ["sfx-type.mp3", k, 0.16 + 0.06 * hash(i + 70)]),
    ...[...CMD].map((ch, i) => (ch === " " ? null : ["sfx-type.mp3", A.cmd + i * CMD_KEY, 0.15 + 0.06 * hash(i + 90)])).filter(Boolean),
    ["sfx-click.mp3", A.enter1, 0.6],
    ["sfx-drop.mp3", A.fail, 0.8],
    ["sfx-swoosh.mp3", A.cardIn, 0.4],
    ["sfx-toss.mp3", A.ins, 0.4],
    ["sfx-click.mp3", A.enter2, 0.6],
    ["sfx-success.mp3", A.pass, 0.55],
    ["sfx-fill.mp3", A.whip, 0.5],
    ...A.surf.map((tb, i) => ["sfx-toss.mp3", tb, 0.42 + 0.03 * i]),
    ["sfx-swoosh.mp3", A.focus, 0.45],
    ["sfx-send.mp3", A.grow, 0.5],
  ];
  window.filmReady = (async () => {
    await Promise.all([
      document.fonts.load("400 17px Geist"), document.fonts.load("650 17px Geist"),
      document.fonts.load("400 13px 'Geist Mono'"), document.fonts.load("400 168px 'Instrument Serif'"),
    ]);
    await document.fonts.ready;
    build();
    seek(0);
    return true;
  })();
})();
