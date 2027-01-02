import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import vm from "node:vm";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const light = css.slice(css.indexOf("/* v1.27.0"));

test("v1.27: hand cards fill the player panel height", () => {
  // Dock vertical padding is 2px top and 2px plus safe area
  // bottom; the hand row has no top inset of its own.
  assert.match(light,
    /#dock\{padding:2px 10px calc\(2px \+ env\(safe-area-inset-bottom\)\)\}/);
  assert.match(light, /#hand \.card\{height:100%\}/);
  // Budgets, safe area zero: card = dock - 4px.
  // Phone 852x393: dock 31svh = 121.83, card 117.83 (96.7
  // percent of the panel), width 84.16 at 5:7. Was 103.8.
  const phoneDock = Math.min(0.31 * 393, 238);
  const phoneCard = phoneDock - 4;
  assert.ok(Math.abs(phoneCard - 117.83) < 0.01, phoneCard);
  assert.ok(phoneCard / phoneDock > 0.96);
  assert.ok(Math.abs(phoneCard * 5 / 7 - 84.16) < 0.01);
  // Desktop 1440x900: dock capped 238, card 234 (98.3
  // percent), width 167.14. Was 218.
  const deskDock = Math.min(Math.max(140, 0.31 * 900), 238);
  const deskCard = deskDock - 4;
  assert.equal(deskCard, 234);
  assert.ok(deskCard / deskDock > 0.98);
  assert.ok(Math.abs(deskCard * 5 / 7 - 167.14) < 0.01);
  // Landscape stacking: fit with gaps, compress to 10,
  // scroll beyond, right card over left. Portrait stacks
  // to 50 percent overlap instead.
  assert.match(app, /function handStep\(avail, cardW, count, gap, portrait\)/);
  assert.match(app, /Math\.min\(count, 10\)/);
  assert.match(app, /Math\.max\(cardW \* 0\.5,/);
});

test("v1.27: selected raise reads without clipping", () => {
  // The hand row box extends one raise above the dock
  // (negative margin balanced by top padding), so the scroll
  // clip edge sits a full raise above the card top and the
  // raised card is never cut, phone or desktop.
  assert.match(light, /:root\{--hand-raise:14px\}/);
  assert.match(light, /--hand-raise:8px/);
  // Portrait raise sits between the two, keyed the same way.
  assert.match(light, /--hand-raise:10px;/);
  assert.match(light,
    /#hand\{padding:var\(--hand-raise\) 2px 0;\s*margin-top:calc\(-1 \* var\(--hand-raise\)\)\}/);
  assert.equal(
    light.split("#hand .card.selected{transform:" +
      "translateY(calc(-1 * var(--hand-raise)))}").length - 1, 3,
    "desktop, landscape phone, and portrait raise keyed to the variable");
  // Raise is scoped to the hand; modal pick cards keep theirs.
  assert.ok(!/(^|\n)\.card\.selected\{transform:translateY\(calc/.test(light));
});

test("v1.27: background scheme setting, Dark default, Light sepia", () => {
  assert.match(app, /key: "backgroundScheme", label: "Background"/);
  assert.match(app, /\{ label: "Dark", value: "dark" \}/);
  assert.match(app, /\{ label: "Light", value: "light" \}/);
  assert.match(app, /defaultValue: "dark"/);
  // String segmented values load; only listed options stick.
  assert.match(app,
    /def\.options\.some\(\(o\) => o\.value === value\)/);
  // Applies live through one body class plus the theme color.
  assert.match(app,
    /classList\.toggle\("theme-light", light\)/);
  assert.match(app, /light \? "#efe3ce" : "#171310"/);
  // Light art shipped, cached offline, sensibly sized.
  assert.match(light, /url\('assets\/table-background-light\.webp'\)/);
  assert.match(sw, /sanguosha-v103/);
  assert.match(sw, /"\.\/assets\/table-background-light\.webp"/);
  const bytes = statSync(new URL(
    "../assets/table-background-light.webp", import.meta.url)).size;
  assert.ok(bytes > 10000 && bytes < 200000, bytes + " bytes");
});

test("v1.27: light scheme readability, role colors and cards untouched", () => {
  // Scheme text colors darken for beige; glass lightens.
  assert.match(light, /body\.theme-light\{\s*--ink:#2b2118; --muted:#6d5b40; --gold:#7c5506;/);
  assert.match(light, /--glass:linear-gradient\(135deg,rgba\(255,252,244,\.68\)/);
  assert.match(light, /--glassline:rgba\(122,90,45,\.38\)/);
  // Audited surfaces flip: phase, thinking, prompt, dropdown,
  // name column, pile and centre labels, empty tiles.
  for (const sel of ["#phase", "#phase b", ".thinking", "#promptbar",
      "#headmenu", ".nameplate", ".pile", "#played", ".emptytile",
      "#setup .pickdetail", ".skillbtn.skill-unusable"]) {
    assert.ok(light.includes("body.theme-light " + sel),
      "light override for " + sel);
  }
  // Role colors exact and never overridden per scheme.
  assert.match(css, /--role-monarch:#C82828; --role-minister:#D98A16;/);
  assert.match(css, /--role-rebel:#2E8B57; --role-turncoat:#2B5B84;/);
  assert.ok(!light.includes("--role-"), "no role color override");
  // Card faces never restyled per scheme.
  assert.ok(!/body\.theme-light \.(card|showcard)\b/.test(light));
  // Contrast: light text on the map centre #f4ead7, dark text
  // on the dark table average #222e2d, all at least 4.5 to 1.
  const lum = (hex) => {
    const f = (c) => c <= 0.03928 ? c / 12.92
      : ((c + 0.055) / 1.055) ** 2.4;
    const [r, g, b] = [1, 3, 5].map((i) =>
      f(parseInt(hex.slice(i, i + 2), 16) / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const fg of ["#2b2118", "#6d5b40", "#7c5506"]) {
    assert.ok(ratio(fg, "#f4ead7") >= 4.5, fg + " on beige");
  }
  for (const fg of ["#f3ead9", "#cbbfa5", "#e8c98a"]) {
    assert.ok(ratio(fg, "#222e2d") >= 4.5, fg + " on dark");
  }
});

test("v1.27: scheme persists, corrupt save falls back to Dark", () => {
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
  const run = (store) => {
    const els = new Map();
    const getEl = (id) => {
      if (!els.has(id)) els.set(id, new El(id));
      return els.get(id);
    };
    const meta = new El("meta");
    const sandbox = {
      console, setTimeout, clearTimeout, setInterval, clearInterval,
      document: {
        getElementById: getEl, querySelectorAll: () => [],
        querySelector: (sel) =>
          sel.includes("theme-color") ? meta : null,
        createElement: () => new El(),
        createElementNS: () => new El(), addEventListener: () => {},
        body: getEl("body"),
        documentElement: Object.assign(new El("html"),
          { requestFullscreen: async () => {} }),
        getAnimations: () => [],
      },
      navigator: {},
      localStorage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
      requestAnimationFrame: (fn) => setTimeout(fn, 0),
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      screen: {}, Image: class {}, performance,
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.window.addEventListener = () => {};
    vm.createContext(sandbox);
    vm.runInContext(bundle, sandbox, { filename: "bundle.js" });
    return { fx: sandbox.__sanguoshaFx, body: getEl("body"), meta };
  };

  // Fresh device: Dark default, no light class, dark theme color.
  const store = new Map();
  const first = run(store);
  assert.equal(first.fx.settings.backgroundScheme, "dark");
  assert.equal(first.body.classList.contains("theme-light"), false);
  assert.equal(first.meta.getAttribute("content"), "#171310");

  // Switch to Light: applies live and persists.
  first.fx.settings.backgroundScheme = "light";
  first.fx.saveSettings();
  assert.equal(first.body.classList.contains("theme-light"), true);
  assert.equal(first.meta.getAttribute("content"), "#efe3ce");
  const saved = JSON.parse(store.get("sanguosha.settings.v1"));
  assert.equal(saved.backgroundScheme, "light");

  // Next visit: Light restored from storage at load.
  const second = run(store);
  assert.equal(second.fx.settings.backgroundScheme, "light");
  assert.equal(second.body.classList.contains("theme-light"), true);

  // Corrupt value: falls back to Dark, never a broken scheme.
  store.set("sanguosha.settings.v1",
    JSON.stringify({ backgroundScheme: "sepia", settingsVersion: 3 }));
  const third = run(store);
  assert.equal(third.fx.settings.backgroundScheme, "dark");
  assert.equal(third.body.classList.contains("theme-light"), false);
});
