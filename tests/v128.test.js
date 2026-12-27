import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

test("v1.28: away hold wired to true hidden state only", () => {
  // visibilitychange keyed on document.hidden, pagehide as
  // backup, pageshow for back-forward cache restores. No
  // blur or focus listeners, so a notification banner or a
  // brief overlay never pauses the game. No grace timer.
  assert.match(app, /addEventListener\("visibilitychange"/);
  assert.match(app, /if \(document\.hidden\) onAwayHidden\(\);/);
  assert.match(app, /addEventListener\("pagehide", onAwayHidden\)/);
  assert.match(app, /addEventListener\("pageshow", onAwayVisible\)/);
  assert.ok(!/addEventListener\("(blur|focus)"/.test(app));
  assert.match(app, /setPaused\(true, "away"\)/);
  assert.match(app, /setPaused\(false, "away"\)/);
  assert.match(sw, /sanguosha-v63/);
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
  const docListeners = new Map();
  const winListeners = new Map();
  const on = (map) => (type, fn) => {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  };
  const fire = (map) => (type) =>
    (map.get(type) || []).forEach((fn) => fn({}));
  const documentStub = {
    hidden: false,
    getElementById: getEl, querySelectorAll: () => [],
    querySelector: () => null,
    createElement: () => new El(),
    createElementNS: () => new El(),
    addEventListener: on(docListeners),
    body: getEl("body"),
    documentElement: Object.assign(new El("html"),
      { requestFullscreen: async () => {} }),
    getAnimations: () => [],
  };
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
    screen: {}, Image: class {}, performance,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = on(winListeners);
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: "bundle.js" });
  const hide = () => {
    documentStub.hidden = true;
    fire(docListeners)("visibilitychange");
  };
  const show = () => {
    documentStub.hidden = false;
    fire(docListeners)("visibilitychange");
  };
  return { fx: sandbox.__sanguoshaFx, body: getEl("body"), getEl,
    hide, show, fireWin: fire(winListeners) };
}

test("v1.28: home screen leaving and returning does nothing", () => {
  const { fx, getEl, hide, show } = loadBundle();
  hide();
  assert.equal(fx.isPaused(), false);
  assert.deepEqual([...fx.pauseReasons()], []);
  show();
  assert.equal(fx.isPaused(), false);
  assert.equal(getEl("headmenu").classList.contains("open"), false);
  assert.equal(getEl("menupopup").classList.contains("open"), false);
});

test("v1.30: in game, away holds and return opens the Menu popup", () => {
  const { fx, body, getEl, hide, show } = loadBundle();
  body.classList.add("ingame");
  hide();
  assert.equal(fx.isPaused(), true);
  assert.deepEqual([...fx.pauseReasons()], ["away"]);
  assert.equal(getEl("menupopup").classList.contains("open"), false);
  // Return: still paused, Menu popup open as the signal, the
  // hamburger dropdown stays shut.
  show();
  assert.equal(fx.isPaused(), true);
  assert.equal(getEl("menupopup").classList.contains("open"), true);
  assert.equal(getEl("headmenu").classList.contains("open"), false);
  assert.deepEqual([...fx.pauseReasons()].sort(), ["away", "manual"]);
  // Resume releases the away hold and the menu hold together.
  getEl("resumebtn").onclick();
  assert.equal(getEl("menupopup").classList.contains("open"), false);
  assert.equal(fx.isPaused(), false);
  assert.deepEqual([...fx.pauseReasons()], []);
});

test("v1.30: Resume releases away, portrait still holds", () => {
  const { fx, body, getEl, hide, show } = loadBundle();
  body.classList.add("ingame");
  // Portrait pause already holding when the player leaves.
  fx.setPaused(true, "rotate");
  hide();
  show();
  assert.equal(getEl("menupopup").classList.contains("open"), true);
  getEl("resumebtn").onclick();
  assert.equal(fx.isPaused(), true, "portrait still holds");
  assert.deepEqual([...fx.pauseReasons()], ["rotate"]);
  fx.setPaused(false, "rotate");
  assert.equal(fx.isPaused(), false);
  // Menu opened by hand, then away and back: one popup, no
  // double state, Resume clears both holds.
  getEl("menubtn").onclick();
  assert.deepEqual([...fx.pauseReasons()], ["manual"]);
  hide();
  show();
  assert.equal(getEl("menupopup").classList.contains("open"), true);
  assert.deepEqual([...fx.pauseReasons()].sort(), ["away", "manual"]);
  getEl("resumebtn").onclick();
  assert.equal(fx.isPaused(), false);
  assert.deepEqual([...fx.pauseReasons()], []);
});

test("v1.30: pagehide holds, pageshow returns with the Menu popup", () => {
  const { fx, body, getEl, fireWin } = loadBundle();
  body.classList.add("ingame");
  fireWin("pagehide");
  assert.equal(fx.isPaused(), true);
  assert.deepEqual([...fx.pauseReasons()], ["away"]);
  fireWin("pageshow");
  assert.equal(fx.isPaused(), true);
  assert.equal(getEl("menupopup").classList.contains("open"), true);
  assert.equal(getEl("headmenu").classList.contains("open"), false);
  // Closing the popup by tapping outside it also releases.
  getEl("menupopup").onclick({ target: getEl("menupopup") });
  assert.equal(fx.isPaused(), false);
  assert.deepEqual([...fx.pauseReasons()], []);
});
