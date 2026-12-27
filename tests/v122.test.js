import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("v1.23: no header bar, corner buttons and plain phase", () => {
  assert.doesNotMatch(html, /<header>/);
  const app = html.slice(html.indexOf('<div id="app">'),
    html.indexOf('<main id="table"'));
  assert.match(app, /id="hamburgerbtn"[^>]*aria-label="More options"/);
  assert.match(app, /aria-haspopup="true"/);
  assert.match(app, /aria-expanded="false"/);
  assert.match(app, /aria-controls="headmenu"/);
  assert.match(app,
    /class="bars" aria-hidden="true"><span><\/span><span><\/span><span><\/span>/);
  assert.match(css, /#hamburgerbtn \.bars\{display:flex;flex-direction:column;/);
  assert.match(css, /#hamburgerbtn \.bars span\{display:block;/);
  const buttons = [...app.matchAll(/<button id="(\w+)"/g)]
    .map((m) => m[1]);
  assert.deepEqual(buttons, ["hamburgerbtn", "logbtn"]);
  assert.match(app, /id="logbtn"[^>]*>Game Log</);
  assert.ok(app.indexOf('id="hamburgerbtn"') <
    app.indexOf('id="phase"'));
  assert.ok(app.indexOf('id="phase"') <
    app.indexOf('id="logbtn"'));
  assert.match(css, /\.cornerbtn\{position:fixed;z-index:160;/);
  assert.match(css, /min-height:44px;height:44px/);
  assert.match(css, /#phase\{position:fixed;z-index:40;/);
  assert.match(html, /<div id="startscreen"[\s\S]*?<h1>SANGUOSHA<\/h1>/);
});

test("v1.22: dropdown holds Menu, Fullscreen, AI Takeover in order", () => {
  const menu = html.slice(html.indexOf('id="headmenu"'),
    html.indexOf('id="actionbanner"'));
  const items = [...menu.matchAll(/<button id="(\w+)"[^>]*>([^<]+)</g)]
    .map((m) => [m[1], m[2]]);
  assert.deepEqual(items, [["menubtn", "Menu"],
    ["fullbtn", "Fullscreen"], ["takeoverbtn", "AI Takeover"]]);
  assert.match(menu, /id="takeoverbtn"[^>]*aria-pressed="false"/);
  // Below the hamburger, left aligned, above setup and dock,
  // below Menu popup, log drawer, and rotate prompt.
  assert.match(css, /#headmenu\{position:fixed;z-index:60;/);
  assert.match(css, /top:calc\(env\(safe-area-inset-top\) \+ 60px\)/);
  assert.match(css, /#headmenu\.open\{display:flex\}/);
  assert.match(css, /#headmenu\{[^}]*display:none;/);
  assert.match(css, /#headmenu:not\(\.open\)/);
  assert.match(css, /#headmenu button\{[^}]*min-height:44px;/);
  assert.match(css, /#headmenu button\{min-height:44px\}/);
  // Glass look without backdrop-filter on the dropdown or items.
  assert.match(css, /#headmenu\{[^}]*backdrop-filter:none/);
  assert.match(css, /#headmenu button\{[^}]*backdrop-filter:none/);
});

test("v1.22: dropdown open, close, and item behaviour wiring", () => {
  assert.match(app, /function closeHeadMenu\(\) \{/);
  assert.match(app, /\$\("headmenu"\)\.classList\.remove\("open"\)/);
  assert.match(app,
    /\$\("hamburgerbtn"\)\.setAttribute\("aria-expanded", "false"\)/);
  assert.match(app, /function toggleHeadMenu\(\) \{/);
  // Toggle routes through open and close. Since v1.30 the
  // dropdown releases nothing; the Menu popup is the paused
  // signal and Resume releases the away hold.
  assert.match(app,
    /if \(\$\("headmenu"\)\.classList\.contains\("open"\)\) closeHeadMenu\(\);\s*else openHeadMenu\(\);/);
  assert.match(app, /\$\("hamburgerbtn"\)\.onclick = toggleHeadMenu;/);
  // Choosing any item closes the dropdown first, behaviour kept.
  assert.match(app,
    /\$\("fullbtn"\)\.onclick = \(\) => \{ closeHeadMenu\(\); goFullscreen\(\); \};/);
  assert.match(app, /\$\("menubtn"\)\.onclick = openMenu;/);
  assert.match(app,
    /function openMenu\(\) \{\s*closeHeadMenu\(\);\s*setPaused\(true\);/);
  assert.match(app,
    /\$\("takeoverbtn"\)\.onclick = \(\) => \{\s*closeHeadMenu\(\);\s*setAiTakeover\(!aiTakeover\);/);
  assert.match(app,
    /\$\("logbtn"\)\.onclick = \(ev\) => \{\s*ev\.stopPropagation\(\);\s*closeHeadMenu\(\);/);
  // Outside tap and Escape close it.
  assert.match(app,
    /!\$\("headmenu"\)\.contains\(ev\.target\) &&\s*!\$\("hamburgerbtn"\)\.contains\(ev\.target\)/);
  assert.match(app,
    /if \(ev\.key !== "Escape"\) return;\s*if \(\$\("headmenu"\)\.classList\.contains\("open"\)\) \{\s*closeHeadMenu\(\);/);
  // New game and home close it too, takeover starts off.
  assert.match(app, /function closeAllOverlays\(\) \{\s*closeHeadMenu\(\);/);
});

test("v1.22: AI Takeover state visible with dropdown closed", () => {
  assert.match(html, /class="takeoverdot" aria-hidden="true"/);
  assert.match(css, /#hamburgerbtn \.takeoverdot\{[^}]*display:none;/);
  assert.match(css, /#hamburgerbtn\.takeover-on \.takeoverdot\{display:block\}/);
  assert.match(app,
    /\$\("hamburgerbtn"\);\s*if \(burger\) burger\.classList\.toggle\("takeover-on", aiTakeover\);/);
  assert.match(app,
    /btn\.setAttribute\("aria-pressed", aiTakeover \? "true" : "false"\)/);
  assert.match(css, /#takeoverbtn\.takeover-on\{background:linear-gradient/);
  assert.match(css, /body\.takeover #phase::after\{content:" · AI Takeover"/);
});

test("v1.22: fixed overlays live outside the table stacking context", () => {
  const table = html.slice(html.indexOf('<main id="table"'),
    html.indexOf("</main>"));
  for (const id of ["setup", "actionbanner", "bumperpopup",
    "sowingpopup", "headmenu"]) {
    assert.ok(!table.includes('id="' + id + '"'),
      id + " must not be inside #table");
    assert.ok(html.indexOf('id="' + id + '"') >
      html.indexOf("</main>"), id + " sits after the table");
  }
  // Layer order: table and dock 1, setup 35, bumper/sowing 46,
  // banner 48, dropdown 60, Menu 90, rules/settings 95,
  // log 140, corner buttons 160, rotate 999.
  assert.match(css, /#table\{position:relative;z-index:1\}/);
  assert.match(css, /#dockwrap\{position:relative;z-index:1\}/);
  assert.match(css, /#setup\{position:fixed;left:50%;z-index:35;/);
  assert.match(css, /#bumperpopup\{position:fixed;left:50%;top:46px;z-index:46;/);
  assert.match(css, /#sowingpopup\{position:fixed;left:50%;top:52px;z-index:46;/);
  assert.match(css, /#actionbanner\{position:fixed;left:50%;top:64px;z-index:48;/);
  assert.match(css, /#menupopup\{z-index:90\}/);
  assert.match(css, /#rulesview,#settingsview\{z-index:95\}/);
  assert.match(css, /#logdrawer\{z-index:140\}/);
  assert.match(css, /\.cornerbtn\{position:fixed;z-index:160;/);
  assert.match(css, /#rotate\{position:fixed;inset:0;z-index:999;/);
});

test("v1.24: phone setup panel enlarged, below corner buttons", () => {
  assert.match(css, /#setup\{position:fixed;z-index:35;left:50%;\s*top:calc\(var\(--safe-t\) \+ 60px\);/);
  assert.match(css, /height:min\(78svh,calc\(100svh - var\(--safe-t\) - var\(--safe-b\) - 72px\)\);/);
  assert.match(css, /#setup \.choices\{display:grid;grid-template-columns:repeat\(3,auto\);/);
  assert.match(css, /#setup \.gpick\{width:clamp\(80px,25svh,150px\)\}/);
  assert.match(css, /#setup \.monarchshow \.gpick\{width:clamp\(96px,30svh,180px\)\}/);
  assert.match(css, /#setup \.pickdetail\{min-width:clamp\(170px,44svh,230px\);/);
  assert.match(app, /\$\("setup"\)\.style\.display = S\.setupActive \? "flex" : "none";/);
  for (const [w, h] of [[852, 393], [844, 390], [740, 360],
    [932, 430], [667, 375]]) {
    const panelW = Math.min(980, 0.94 * w, w - 16);
    const panelH = Math.min(0.78 * h, h - 72);
    const top = 60;
    const dockTop = h - Math.min(0.31 * h, 238);
    // Panel top clears the 44px corner buttons (bottom at 52).
    assert.ok(top >= 54, `panel top below corner buttons at ${w}x${h}`);
    // About 70 percent of screen area, covering part of the dock.
    const area = panelW * panelH / (w * h);
    assert.ok(area > 0.65 && area < 0.76,
      `panel area ${(area * 100).toFixed(1)}% at ${w}x${h}`);
    assert.ok(top + panelH > dockTop,
      `panel covers dock at ${w}x${h}`);
    assert.ok(top + panelH <= h - 8, `panel on screen at ${w}x${h}`);
  }
});

test("v1.24: desktop setup panel proportionate, no dock limit", () => {
  assert.match(css,
    /top:calc\(env\(safe-area-inset-top\) \+ 60px\);/);
  assert.match(css, /width:min\(1240px,94vw\);/);
  for (const [w, h] of [[1440, 900], [1280, 800], [1920, 1080]]) {
    const panelW = Math.min(1240, 0.94 * w);
    const panelH = Math.min(0.78 * h, h - 72);
    assert.ok(60 + panelH <= h - 8, `panel on screen at ${w}x${h}`);
    assert.ok(panelW <= 1240, `panel width capped at ${w}x${h}`);
  }
});

test("v1.22: shipped bundle dropdown behaviour, DOM stub", () => {
  const bundle = readFileSync(new URL("../src/bundle.js", import.meta.url), "utf8");
  class El {
    constructor(id = "") {
      this.id = id;
      this.children = [];
      this.dataset = {};
      this.style = new Proxy({}, {
        get: (t, k) => k === "setProperty" || k === "removeProperty"
          ? () => {} : t[k],
        set: (t, k, v) => { t[k] = v; return true; },
      });
      this.attrs = {};
      this._classes = new Set();
      this.textContent = "";
      this.innerHTML = "";
      this.title = "";
      this.disabled = false;
      this.onclick = null;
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
    contains(other) { return other === this || this.children.includes(other); }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40 };
    }
    closest() { return null; }
  }

  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, new El(id));
    return els.get(id);
  };
  // Seed classes/attrs from the real markup where they matter.
  for (const m of html.matchAll(/id="([\w-]+)"[^>]*class="([^"]*)"/g)) {
    m[2].split(/\s+/).forEach((c) => c && getEl(m[1])._classes.add(c));
  }
  getEl("hamburgerbtn").attrs["aria-expanded"] = "false";
  getEl("takeoverbtn").attrs["aria-pressed"] = "false";
  // headmenu children for contains() checks.
  getEl("headmenu").children = [getEl("menubtn"), getEl("fullbtn"),
    getEl("takeoverbtn")];

  const docListeners = {};
  const documentStub = {
    getElementById: getEl,
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: () => new El(),
    createElementNS: () => new El(),
    addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
    body: getEl("body"),
    documentElement: Object.assign(new El("html"), {
      requestFullscreen: async () => { fullscreenCalls++; },
    }),
    getAnimations: () => [],
  };
  let fullscreenCalls = 0;
  const store = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: documentStub,
    navigator: {},
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    screen: {},
    Image: class { },
    performance,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: "bundle.js" });

  const burger = getEl("hamburgerbtn"), menu = getEl("headmenu");
  const click = (el) => el.onclick && el.onclick({ target: el, stopPropagation() {} });
  const docClick = (target) =>
    (docListeners.click || []).forEach((fn) => fn({ target }));
  const escape = () =>
    (docListeners.keydown || []).forEach((fn) => fn({ key: "Escape" }));

  // Starts closed, aria in sync.
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(burger.attrs["aria-expanded"], "false");
  // Hamburger opens, toggles shut.
  click(burger);
  assert.equal(menu.classList.contains("open"), true);
  assert.equal(burger.attrs["aria-expanded"], "true");
  click(burger);
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(burger.attrs["aria-expanded"], "false");
  // Outside tap closes; tap inside does not.
  click(burger); docClick(getEl("table"));
  assert.equal(menu.classList.contains("open"), false);
  click(burger); docClick(getEl("menubtn"));
  assert.equal(menu.classList.contains("open"), true, "inside tap keeps open");
  // Escape closes.
  escape();
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(burger.attrs["aria-expanded"], "false");
  // Menu item: closes dropdown, opens menu popup, pauses.
  click(burger); click(getEl("menubtn"));
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(getEl("menupopup").classList.contains("open"), true);
  assert.equal(getEl("body").classList.contains("paused"), true);
  assert.equal(sandbox.__sanguoshaFx.isPaused(), true);
  click(getEl("resumebtn"));
  assert.equal(getEl("menupopup").classList.contains("open"), false);
  assert.equal(sandbox.__sanguoshaFx.isPaused(), false);
  // Fullscreen item: closes, calls fullscreen.
  click(burger); click(getEl("fullbtn"));
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(fullscreenCalls, 1);
  // AI Takeover item: closes, state on item, dot, body, phase hook.
  click(burger); click(getEl("takeoverbtn"));
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(sandbox.__sanguoshaFx.isAiTakeover(), true);
  assert.equal(getEl("takeoverbtn").attrs["aria-pressed"], "true");
  assert.equal(getEl("takeoverbtn").classList.contains("takeover-on"), true);
  assert.equal(burger.classList.contains("takeover-on"), true, "gold dot on");
  assert.equal(getEl("body").classList.contains("takeover"), true);
  // Toggle back off.
  click(burger); click(getEl("takeoverbtn"));
  assert.equal(sandbox.__sanguoshaFx.isAiTakeover(), false);
  assert.equal(getEl("takeoverbtn").attrs["aria-pressed"], "false");
  assert.equal(burger.classList.contains("takeover-on"), false);
  // Game Log: closes dropdown, toggles drawer.
  click(burger); click(getEl("logbtn"));
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(getEl("logdrawer").classList.contains("open"), true);
  click(getEl("logbtn"));
  assert.equal(getEl("logdrawer").classList.contains("open"), false);


});
