import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const KEY = "sanguosha.settings.v1";

function loadBundle(store) {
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
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      hidden: false,
      getElementById: getEl, querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => new El(),
      createElementNS: () => new El(),
      addEventListener: () => {},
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
  return sandbox.__sanguoshaFx;
}

test("v1.29.1: old save migrates auto-label on once, rest kept", () => {
  const store = new Map([[KEY, JSON.stringify({
    botSpeed: 2, backgroundScheme: "light",
    autoSkipOwnNegation: false, autoLabelRoles: false,
    settingsVersion: 3 })]]);
  const fx = loadBundle(store);
  assert.equal(fx.settings.autoLabelRoles, true);
  // Other settings untouched by the migration.
  assert.equal(fx.settings.botSpeed, 2);
  assert.equal(fx.settings.backgroundScheme, "light");
  assert.equal(fx.settings.autoSkipOwnNegation, false);
  const saved = JSON.parse(store.get(KEY));
  assert.equal(saved.autoLabelRoles, true);
  assert.equal(saved.settingsVersion, 4);
  assert.equal(saved.botSpeed, 2);
  assert.equal(saved.backgroundScheme, "light");
  // Turning it off again sticks: the migration ran once.
  fx.settings.autoLabelRoles = false;
  fx.saveSettings();
  const again = loadBundle(store);
  assert.equal(again.settings.autoLabelRoles, false);
});

test("v1.29.1: new save with auto-label off is respected", () => {
  const store = new Map([[KEY, JSON.stringify({
    autoLabelRoles: false, settingsVersion: 4 })]]);
  const fx = loadBundle(store);
  assert.equal(fx.settings.autoLabelRoles, false);
});

test("v1.29.1: fresh install defaults auto-label on", () => {
  const fx = loadBundle(new Map());
  assert.equal(fx.settings.autoLabelRoles, true);
  assert.match(sw, /sanguosha-v103/);
});
