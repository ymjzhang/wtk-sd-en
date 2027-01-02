import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const portrait = css.slice(css.indexOf(
  "@media (orientation:portrait) and (max-width:1024px)"));

test("v2.0.0: version stamps and any-orientation manifest", () => {
  assert.equal(pkg.version, "3.2.3");
  assert.equal(manifest.name, "WTK v3.2.3");
  assert.equal(manifest.short_name, "WTK v3.2.3");
  assert.equal(manifest.orientation, "any");
  assert.match(html, /WTK v3.2.3/);
  assert.match(html, /Latest version: v3.2.3/);
  assert.match(sw, /sanguosha-v103/);
  assert.ok(!html.includes('id="rotate"'));
  assert.ok(!css.includes("#rotate{"));
});

test("v2 portrait geometry at 390x844 and 360x740", () => {
  assert.match(portrait, /--dock:25svh/);
  assert.match(portrait, /--human-tile-w:min\(25\.4vw,150px,17svh\)/);
  assert.match(portrait,
    /body\.mode8\{--human-tile-w:min\(22\.1vw,132px,15svh\)\}/);
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const panel = h * 0.25;
    const tile5 = Math.min(w * 0.254, 150, h * 0.17);
    const tile8 = Math.min(w * 0.221, 132, h * 0.15);
    assert.ok(Math.abs(panel - (w === 390 ? 211 : 185)) < 0.01);
    assert.ok(tile5 > (w === 390 ? 98 : 91) && tile5 < 100,
      `5P tile ${tile5} at ${w}x${h}`);
    assert.ok(tile8 > (w === 390 ? 85 : 78) && tile8 < 87,
      `8P tile ${tile8} at ${w}x${h}`);
    // Three 8P rows plus corner band fit above the prompt row.
    const rowsBottom = 56 + tile8 * 1.2 * 3 + 24;
    assert.ok(rowsBottom < h - panel - 36,
      `8P rows end ${rowsBottom} at ${w}x${h}`);
  }
  // Arch and full-width row centres.
  for (const rule of ["#seat-left{left:18%", "#seat-right{left:82%",
    "#seat-top-left{left:26%", "#seat-top-right{left:74%",
    "body.mode8 #seat-left-bottom{left:17%",
    "body.mode8 #seat-right-bottom{left:83%",
    "body.mode8 #seat-top-center{left:50%"]) {
    assert.ok(portrait.includes(rule), rule);
  }
  // Piles under top tiles, active card larger, response row.
  assert.match(portrait, /\.pile\{width:48px;top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \+ 14px\)/);
  assert.match(portrait, /body\.mode8 \.pile\{top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \+ 38px\)\}/);
  assert.match(portrait, /#played \.center-slot:first-child\{flex:0 0 100%\}/);
  assert.match(portrait, /#played \.center-slot:first-child \.showcard\{\s*width:min\(22\.3vw,96px\)/);
  assert.match(portrait, /#center\{left:0;right:0;bottom:calc\(var\(--prompt-h\) \+ 22px\)/);
});

test("v2 portrait panel: skills below tile, text matches End Turn", () => {
  assert.match(html, /id="selfcol">\s*<div id="me"><\/div>\s*<div id="actions">/);
  assert.match(portrait, /#selfcol\{display:flex;flex-direction:column/);
  assert.match(portrait, /#skillbtns \.skillbtn\{min-height:28px;max-height:38px;[^}]*font-size:var\(--endbtn-font\)[^}]*hyphens:auto/);
  assert.match(portrait, /#endbtn\{[^}]*font-size:var\(--endbtn-font\)/);
  assert.match(portrait, /#promptbar\{left:8px;[^}]*bottom:calc\(var\(--dock\) \+ 3px\)/);
  assert.match(portrait, /#endbtn\{right:8px/);
  // Card art starts below the suit and rank head row.
  assert.match(css, /\.card \.cardhead[^{]*\{[^}]*min-height:31cqw/);
});

test("v2 home: portrait tiles stack modestly, landscape shrinks", () => {
  assert.match(portrait, /\.modewrap\{flex-direction:column;gap:14px\}/);
  assert.match(portrait,
    /#startscreen \.modecard\{width:min\(320px,80vw\);height:auto;\s*min-height:148px/);
  assert.match(css, /#startscreen \.modecard\{width:min\(260px,38vw\);\s*height:min\(158px,44svh\)\}/);
});

test("v2 hamburger order, no Menu or Fullscreen item", () => {
  const menu = html.slice(html.indexOf('id="headmenu"'),
    html.indexOf('id="actionbanner"'));
  const items = [...menu.matchAll(/<button id="(\w+)"[^>]*>([^<]+)</g)]
    .map((m) => [m[1], m[2]]);
  assert.deepEqual(items, [["homebtn", "Home Page"],
    ["rulesbtn", "Game Rules"], ["settingsbtn", "Settings"],
    ["takeoverbtn", "AI Takeover"], ["resumebtn", "Resume"]]);
  assert.ok(!html.includes('id="menubtn"'));
  assert.ok(!html.includes('id="fullbtn"'));
  assert.match(app, /function openHeadMenu\(\) \{\s*closeSpeedMenu\(\);\s*setPaused\(true, "menu"\);/);
  assert.match(app, /function closeHeadMenu\(resume = true\) \{[\s\S]*?setPaused\(false, "away"\);/);
  assert.match(app, /function onAwayVisible\(\) \{[\s\S]*?openHeadMenu\(\);/);
  assert.match(app, /function closeRules\(\) \{[^}]*openHeadMenu\(\);/);
  assert.match(app, /function closeSettings\(\) \{[^}]*openHeadMenu\(\);/);
});

function loadBundle() {
  const bundle = readFileSync(
    new URL("../src/bundle.js", import.meta.url), "utf8");
  class El {
    constructor(id = "") {
      this.id = id; this.children = []; this.dataset = {};
      this.style = new Proxy({}, {
        get: (t, k) => k === "setProperty" || k === "removeProperty"
          ? () => {} : t[k],
        set: (t, k, v) => { t[k] = v; return true; },
      });
      this.attrs = {}; this._classes = new Set();
      this.textContent = ""; this.innerHTML = ""; this.title = "";
      this.disabled = false; this.onclick = null;
      this.scrollHeight = 0; this.scrollTop = 0; this.clientHeight = 0;
      const self = this;
      this.classList = {
        add: (...c) => c.forEach((x) => self._classes.add(x)),
        remove: (...c) => c.forEach((x) => self._classes.delete(x)),
        contains: (c) => self._classes.has(c),
        toggle: (c, force) => {
          const on = force === undefined ? !self._classes.has(c) : !!force;
          on ? self._classes.add(c) : self._classes.delete(c);
          return on;
        },
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
    addEventListener() {}
    appendChild(c) { this.children.push(c); return c; }
    querySelectorAll() { return []; }
    querySelector() { return null; }
    contains(other) { return other === this; }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 100, bottom: 40,
        width: 100, height: 40 };
    }
    closest() { return null; }
  }
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, new El(id));
    return els.get(id);
  };
  let portraitMatches = false;
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      hidden: false, getElementById: getEl,
      querySelectorAll: () => [], querySelector: () => null,
      createElement: () => new El(), createElementNS: () => new El(),
      addEventListener() {}, body: getEl("body"),
      documentElement: Object.assign(new El("html"),
        { requestFullscreen: async () => {} }),
      getAnimations: () => [],
    },
    navigator: {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    matchMedia: () => ({ matches: portraitMatches,
      addEventListener() {} }),
    screen: {}, Image: class {}, performance,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: "bundle.js" });
  return { fx: sandbox.__sanguoshaFx, getEl,
    setPortrait: (v) => { portraitMatches = v; } };
}

test("v2 rotation switches layout without pausing", () => {
  const { fx, getEl, setPortrait } = loadBundle();
  setPortrait(true);
  assert.equal(fx.syncOrientationLayout(), true);
  assert.ok(getEl("body").classList.contains("portrait-layout"));
  assert.equal(fx.isPaused(), false);
  setPortrait(false);
  assert.equal(fx.syncOrientationLayout(), false);
  assert.ok(!getEl("body").classList.contains("portrait-layout"));
  assert.equal(fx.isPaused(), false);
  assert.deepEqual([...fx.pauseReasons()], []);
});

test("v2 hamburger pauses, Resume and away cue behave", () => {
  const { fx, getEl } = loadBundle();
  getEl("body").classList.add("ingame");
  fx.openHeadMenu();
  assert.ok(getEl("headmenu").classList.contains("open"));
  assert.equal(fx.isPaused(), true);
  getEl("resumebtn").onclick();
  assert.ok(!getEl("headmenu").classList.contains("open"));
  assert.equal(fx.isPaused(), false);
  fx.onAwayHidden();
  assert.equal(fx.isPaused(), true);
  fx.onAwayVisible();
  assert.ok(getEl("headmenu").classList.contains("open"));
  assert.equal(fx.isPaused(), true);
  fx.closeHeadMenu();
  assert.equal(fx.isPaused(), false);
  assert.deepEqual([...fx.pauseReasons()], []);
});

test("v2 portrait hand stacks to 50 percent then scrolls", () => {
  const { fx } = loadBundle();
  // 131px cards, 284px viewport, nine cards: step floor is
  // 50 percent of card width, so overlap caps at 50 percent
  // and the row spans beyond the viewport, hence scrolls.
  const step = fx.handStep(284, 131, 9, 9, true);
  assert.ok(Math.abs(step - 131 * 0.5) < 0.001);
  assert.ok(131 + step * 8 > 284);
  // Fewer cards spread to fill before reaching the floor.
  const spread = fx.handStep(284, 131, 3, 9, true);
  assert.ok(Math.abs(spread - (284 - 131) / 2) < 0.001);
});
