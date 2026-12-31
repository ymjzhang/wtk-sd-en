import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const bundle = readFileSync(new URL("../src/bundle.js", import.meta.url), "utf8");
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

function loadBundle() {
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
    contains(other) {
      return other === this || this.children.includes(other);
    }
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
  for (const m of html.matchAll(/id="([\w-]+)"[^>]*class="([^"]*)"/g)) {
    m[2].split(/\s+/).forEach((c) => c && getEl(m[1])._classes.add(c));
  }
  getEl("headmenu").children = [getEl("homebtn"), getEl("rulesbtn"),
    getEl("settingsbtn"), getEl("takeoverbtn"), getEl("resumebtn")];
  const docListeners = {};
  const store = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      getElementById: getEl,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => new El(),
      createElementNS: () => new El(),
      addEventListener: (ev, fn) => {
        (docListeners[ev] ||= []).push(fn);
      },
      body: getEl("body"),
      documentElement: new El("html"),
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
    screen: {},
    Image: class {},
    performance,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: "bundle.js" });
  const click = (el) =>
    el.onclick && el.onclick({ target: el, stopPropagation() {} });
  const docClick = (target) =>
    (docListeners.click || []).forEach((fn) => fn({ target }));
  const escape = () =>
    (docListeners.keydown || []).forEach((fn) => fn({ key: "Escape" }));
  return { sandbox, getEl, click, docClick, escape };
}

test("v3.0.7 explicit Resume clears every pause hold", () => {
  const { sandbox, getEl, click } = loadBundle();
  const fx = sandbox.__sanguoshaFx;
  const reasons = () => [...fx.pauseReasons()].sort();
  click(getEl("pausebtn"));
  assert.deepEqual(reasons(), ["button"]);
  click(getEl("hamburgerbtn"));
  assert.deepEqual(reasons(), ["button", "menu"]);
  fx.setPaused(true, "away");
  fx.setPaused(true, "panel");
  getEl("settingsview").classList.add("open");
  click(getEl("resumebtn"));
  assert.deepEqual(reasons(), []);
  assert.equal(fx.isPaused(), false);
  assert.equal(getEl("headmenu").classList.contains("open"), false);
  assert.equal(getEl("settingsview").classList.contains("open"), false);
});

test("v3.0.7 outside tap and hamburger keep independent holds", () => {
  const { sandbox, getEl, click, docClick } = loadBundle();
  const fx = sandbox.__sanguoshaFx;
  const reasons = () => [...fx.pauseReasons()].sort();
  click(getEl("pausebtn"));
  click(getEl("hamburgerbtn"));
  docClick(getEl("table"));
  assert.deepEqual(reasons(), ["button"],
    "outside tap releases menu only");
  click(getEl("hamburgerbtn"));
  click(getEl("hamburgerbtn"));
  assert.deepEqual(reasons(), ["button"],
    "hamburger close releases menu only");
  click(getEl("pausebtn"));
  assert.deepEqual(reasons(), [], "pause button toggles its own hold off");
  click(getEl("pausebtn"));
  assert.deepEqual(reasons(), ["button"], "pause button toggles its own hold on");
});

test("v3.0.7 panel closing returns to dropdown hold", () => {
  const { sandbox, getEl, click } = loadBundle();
  const fx = sandbox.__sanguoshaFx;
  const reasons = () => [...fx.pauseReasons()].sort();
  click(getEl("pausebtn"));
  click(getEl("hamburgerbtn"));
  click(getEl("settingsbtn"));
  assert.deepEqual(reasons(), ["button", "menu", "panel"]);
  click(getEl("closesettings"));
  assert.deepEqual(reasons(), ["button", "menu"],
    "panel close releases panel only and reopens dropdown");
  click(getEl("resumebtn"));
  assert.deepEqual(reasons(), []);
});

test("v3.0.7 version stamps and Resume wiring", () => {
  assert.match(app, /\$\("resumebtn"\)\.onclick = resumeGame;/);
  assert.match(app, /function resumeGame\(\)[\s\S]*?clearPauseReasons\(\);/);
  assert.match(read("package.json"), /"version": "3\.1\.9"/);
  assert.match(read("manifest.webmanifest"), /WTK v3\.1\.9/);
  assert.match(html, /<title>WTK v3\.1\.9<\/title>/);
  assert.match(html, /Latest version: v3\.1\.9/);
  assert.match(read("README.md"), /Current Version:\*\* v3\.1\.9/);
  assert.match(read("sw.js"), /sanguosha-v99/);
  assert.match(read("docs/CHANGES.md"), /## v3\.0\.7/);
});
